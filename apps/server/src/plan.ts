import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 커리어센터 구독: 서버 키로 쓰는 커리어센터 AI의 주간 사용량.
 * - 사용량은 실제로 쓴 토큰을 모델 가격으로 바꿔 센다. 화면에는 "토큰"으로 보이고,
 *   1토큰은 Opus 입력 토큰 하나 값($4 / 100만)이다.
 * - 플랜은 라이트, 플러스, 프로 세 가지이고 주간 한도가 다르다 (프로는 $10 = 250만 토큰).
 * - 한 주는 한국 시간 월요일 0시에 시작한다.
 * - 한도 리셋권을 쓰면 이번 주 사용량이 0으로 돌아간다.
 * - 구독하지 않아도 조금은 무료로 쓴다. 이용권을 받은 첫 주는 한 번 제대로 써 볼 만큼, 그 뒤로는 매주 조금씩.
 *   이용권은 누구나 새로 받을 수 있으므로, 구독하지 않은 기기 전체가 한 주에 쓰는 양에도 상한을 둔다.
 * - 기기는 서버가 서명한 이용권(pass)으로 구분한다.
 * - 인앱결제를 붙이기 전이라 테스트 결제(store: 'test')만 받는다. 로컬(또는 CC_TEST_PURCHASE=1)에서만 열린다.
 * 서버에는 이용권 id, 구독 만료일, 이번 주 사용량, 남은 리셋권만 저장한다.
 */

/** 100만 토큰당 달러 */
const PRICES: { match: RegExp; input: number; output: number; cacheRead: number; cacheWrite: number }[] = [
  { match: /haiku/, input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  { match: /sonnet/, input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  { match: /opus-5-5/, input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  // DeepSeek는 시간대에 따라 값이 반으로 내려가지만, 넉넉하게 비싼 시간대(peak) 값으로 센다
  { match: /deepseek.*pro/, input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite: 1.32 },
  { match: /deepseek/, input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0.3 },
  // 모르는 모델(예비 모델로 넘어간 경우 등)은 Opus 5 값으로 넉넉히 센다
  { match: /./, input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
];
/** 웹 검색 한 번 값 (1,000번에 $10) */
const WEB_SEARCH_USD = 0.01;
/** 1토큰 값 (마이크로달러) */
export const MICROS_PER_TOKEN = 4;

/** 환경 변수가 없거나 비었으면 기본값 */
const usdEnv = (key: string, fallback: number) => {
  const v = Number(process.env[key]);
  return process.env[key] === undefined || process.env[key] === '' || !Number.isFinite(v) ? fallback : Math.max(0, v);
};
/** 구독하지 않은 기기의 첫 주 한도 (회사 알아보기와 모의면접을 한 번씩 해 볼 만큼) */
const freeFirstWeekUsd = () => usdEnv('CC_FREE_FIRST_WEEK_USD', 0.8);
/** 구독하지 않은 기기의 그 뒤 매주 한도 (라이트의 5분의 1) */
const freeWeeklyUsd = () => usdEnv('CC_FREE_WEEKLY_USD', 0.2);
/** 구독하지 않은 기기 전체가 한 주에 쓸 수 있는 양. 다 쓰면 다음 주 월요일까지 무료 사용이 멈춘다 */
const freePoolUsd = () => usdEnv('CC_FREE_POOL_WEEKLY_USD', 20);
const SUB_DAYS = 30;
const MAX_PASSES = () => Number(process.env.CC_MAX_PASSES || 50_000);

export type Tier = 'lite' | 'plus' | 'pro';
/** 월 구독 플랜. weeklyUsd는 한 주에 쓸 수 있는 AI 값(달러) */
const PLANS: Record<Tier, { title: string; price: number; weeklyUsd: number }> = {
  lite: { title: '라이트', price: 2900, weeklyUsd: 1 },
  plus: { title: '플러스', price: 9900, weeklyUsd: 3.2 },
  pro: { title: '프로', price: 29900, weeklyUsd: 10 },
};
const TIERS = Object.keys(PLANS) as Tier[];
const RESET_PRICE = 3900;

const toTokens = (usd: number) => Math.round((usd * 1e6) / MICROS_PER_TOKEN);

export type ProductId = Tier | 'reset';
export const PRODUCT_IDS = ['lite', 'plus', 'pro', 'reset'] as const satisfies readonly ProductId[];

/** 화면에 보여 줄 상품 목록 */
export function products() {
  return {
    plans: TIERS.map((id) => ({ id, title: PLANS[id].title, price: PLANS[id].price, weeklyTokens: toTokens(PLANS[id].weeklyUsd) })),
    reset: { id: 'reset' as const, title: '주간 한도 리셋권', price: RESET_PRICE },
  };
}

// ───────── 쓴 토큰 세기 ─────────

export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

/** 이 요청에서 쓴 값(마이크로달러)을 모은다. AI 제공자가 응답마다 addUsage를 부른다 */
const meter = new AsyncLocalStorage<{ micros: number }>();

export function usageMicros(model: string, u: Usage): number {
  const p = PRICES.find((x) => x.match.test(model))!;
  const usd =
    ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6 +
    (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
  return Math.ceil(usd * 1e6);
}

export function addUsage(model: string, u: Usage | null | undefined) {
  const m = meter.getStore();
  if (m && u) m.micros += usageMicros(model, u);
}

/** 토큰이 아닌 값(검색 같은)을 이 요청에 더한다 (마이크로달러) */
export function addMicros(micros: number) {
  const m = meter.getStore();
  if (m && micros > 0) m.micros += micros;
}

/** fn 안에서 쓴 값을 세어 함께 돌려준다. 실패해도 쓴 만큼은 onDone으로 넘긴다 */
export async function metered<T>(fn: () => Promise<T>, onDone: (micros: number) => Promise<void>): Promise<T> {
  const m = { micros: 0 };
  try {
    return await meter.run(m, fn);
  } finally {
    await onDone(m.micros);
  }
}

// ───────── 저장 ─────────

interface Pass {
  createdAt: number;
  /** 구독 만료 시각(ms). 없거나 지났으면 구독 안 함 */
  subUntil?: number;
  tier?: Tier;
  week: string;
  usedMicros: number;
  tickets: number;
}
interface Store {
  passes: Record<string, Pass>;
  /** 이미 처리한 결제 영수증 (같은 결제를 두 번 주지 않게). 영수증 id → 처리 시각 */
  receipts: Record<string, number>;
  /** 이번 주 구독하지 않은 기기 전체가 쓴 양 */
  free?: { week: string; usedMicros: number };
}
let store: Store | null = null;
let loading: Promise<Store> | null = null;

const dataHome = () => process.env.CC_DATA_HOME || join(process.cwd(), '.cache');
const dir = () => join(dataHome(), 'plan');

async function load(): Promise<Store> {
  if (store) return store;
  loading ??= readFile(join(dir(), 'passes.json'), 'utf8')
    .then((t) => JSON.parse(t) as Store)
    .catch((): Store => ({ passes: {}, receipts: {} }))
    .then((s) => (store = { passes: s.passes ?? {}, receipts: s.receipts ?? {}, free: s.free }));
  return loading;
}

// 저장은 한 번에 하나씩, 임시 파일에 쓴 뒤 이름을 바꿔 깨진 파일이 남지 않게 한다
let saving: Promise<void> = Promise.resolve();
function save(): Promise<void> {
  saving = saving
    .catch(() => undefined)
    .then(async () => {
      await mkdir(dir(), { recursive: true });
      const tmp = join(dir(), `passes.${process.pid}.tmp`);
      await writeFile(tmp, JSON.stringify(store));
      await rename(tmp, join(dir(), 'passes.json'));
    });
  return saving;
}

// 읽고 바꾸는 일을 한 줄로 세워 동시에 온 요청이 같은 값을 읽고 덮어쓰지 않게 한다
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: (s: Store) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => fn(await load()));
  queue = run.catch(() => undefined);
  return run;
}

/** 테스트용: 메모리 상태를 비운다 */
export function resetPlanForTest() {
  store = null;
  loading = null;
  secret = null;
}

// ───────── 서명한 이용권 ─────────

let secret: Promise<Buffer> | null = null;
function passSecret(): Promise<Buffer> {
  secret ??= (async () => {
    if (process.env.CC_PASS_SECRET) return Buffer.from(process.env.CC_PASS_SECRET, 'utf8');
    const file = join(dir(), 'secret');
    const existing = await readFile(file, 'utf8').catch(() => '');
    if (/^[0-9a-f]{64}$/.test(existing.trim())) return Buffer.from(existing.trim(), 'hex');
    await mkdir(dir(), { recursive: true });
    // 이미 다른 프로세스가 만들었으면 그 값을 쓴다
    await writeFile(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }).catch(() => undefined);
    return Buffer.from((await readFile(file, 'utf8')).trim(), 'hex');
  })();
  return secret;
}

const sign = async (id: string) => createHmac('sha256', await passSecret()).update(`pass:${id}`).digest('base64url');

/** 새 이용권. "id.서명" */
export async function issuePass(): Promise<string> {
  const id = randomBytes(16).toString('base64url');
  return `${id}.${await sign(id)}`;
}

/** 이 서버가 서명한 이용권이면 id, 아니면 null */
export async function verifyPass(token: string | undefined): Promise<string | null> {
  if (!token || token.length > 200) return null;
  const [id, mac] = token.split('.');
  if (!id || !mac || !/^[A-Za-z0-9_-]{16,40}$/.test(id)) return null;
  const want = Buffer.from(await sign(id));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

// ───────── 주간 사용량 ─────────

const KST = 9 * 3600_000;
const DAY = 24 * 3600_000;

/** 이번 주(한국 시간 월요일 0시 시작)의 이름과 다음 리셋 시각 */
export function weekOf(now = Date.now()): { week: string; resetAt: number } {
  const local = new Date(now + KST);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - sinceMonday * DAY;
  return { week: new Date(mondayLocal).toISOString().slice(0, 10), resetAt: mondayLocal + 7 * DAY - KST };
}

export interface PlanState {
  plan: 'free' | Tier;
  /** 구독하지 않은 기기의 첫 주라 무료 한도가 넉넉한지 */
  welcome: boolean;
  subUntil: string | null;
  limitTokens: number;
  usedTokens: number;
  leftTokens: number;
  resetAt: string;
  tickets: number;
}

function current(s: Store, id: string, now: number): Pass {
  const { week } = weekOf(now);
  let p = s.passes[id];
  if (!p) {
    // 너무 많으면 쓰지 않는 이용권(구독도, 리셋권도 없는 것)부터 버린다
    if (Object.keys(s.passes).length >= MAX_PASSES()) {
      for (const [k, v] of Object.entries(s.passes)) if (!(v.subUntil && v.subUntil > now) && !v.tickets) delete s.passes[k];
    }
    p = s.passes[id] = { createdAt: now, week, usedMicros: 0, tickets: 0 };
  }
  if (p.week !== week) {
    p.week = week;
    p.usedMicros = 0;
  }
  return p;
}

/** 이번 주 구독하지 않은 기기 전체가 쓴 양 (주가 바뀌면 0부터) */
function freePool(s: Store, now: number): { week: string; usedMicros: number } {
  const { week } = weekOf(now);
  if (s.free?.week !== week) s.free = { week, usedMicros: 0 };
  return s.free;
}

function stateOf(s: Store, p: Pass, now: number): PlanState {
  const sub = !!p.subUntil && p.subUntil > now;
  const tier = sub ? (p.tier ?? 'pro') : null;
  const welcome = !tier && weekOf(p.createdAt).week === p.week;
  const limitTokens = toTokens(tier ? PLANS[tier].weeklyUsd : welcome ? freeFirstWeekUsd() : freeWeeklyUsd());
  // 무료 몫 전체가 바닥나면 구독하지 않은 기기는 다음 주까지 쉰다
  const poolEmpty = !tier && freePool(s, now).usedMicros >= freePoolUsd() * 1e6;
  const usedTokens = poolEmpty ? limitTokens : Math.min(limitTokens, Math.ceil(p.usedMicros / MICROS_PER_TOKEN));
  return {
    plan: tier ?? 'free',
    welcome,
    subUntil: sub ? new Date(p.subUntil!).toISOString() : null,
    limitTokens,
    usedTokens,
    leftTokens: Math.max(0, limitTokens - usedTokens),
    resetAt: new Date(weekOf(now).resetAt).toISOString(),
    tickets: p.tickets,
  };
}

export function planState(id: string, now = Date.now()): Promise<PlanState> {
  return exclusive((s) => stateOf(s, current(s, id, now), now));
}

/** 쓴 만큼 더한다 */
export async function chargeUsage(id: string, micros: number, now = Date.now()): Promise<void> {
  if (micros <= 0) return;
  await exclusive((s) => {
    const p = current(s, id, now);
    p.usedMicros += micros;
    if (!(p.subUntil && p.subUntil > now)) freePool(s, now).usedMicros += micros;
  });
  await save();
}

/**
 * 결제가 끝난 상품을 이용권에 준다. 같은 영수증은 한 번만 준다.
 * 같은 플랜을 다시 사면 한 달을 늘리고, 다른 플랜으로 바꾸면 바로 바뀌고 오늘부터 한 달이다.
 */
export async function grant(id: string, product: ProductId, receipt: string, now = Date.now()): Promise<PlanState> {
  const out = await exclusive((s) => {
    const p = current(s, id, now);
    if (s.receipts[receipt]) return stateOf(s, p, now);
    s.receipts[receipt] = now;
    // 영수증 기록은 40일이 지나면 버린다
    for (const [k, at] of Object.entries(s.receipts)) if (at < now - 40 * DAY) delete s.receipts[k];
    if (product === 'reset') p.tickets += 1;
    else {
      const active = !!p.subUntil && p.subUntil > now;
      p.subUntil = (active && p.tier === product ? p.subUntil! : now) + SUB_DAYS * DAY;
      p.tier = product;
    }
    return stateOf(s, p, now);
  });
  await save();
  return out;
}

/** 리셋권 하나를 써서 이번 주 사용량을 비운다. 쓸 수 없으면 그 까닭 */
export async function useTicket(id: string, now = Date.now()): Promise<PlanState | 'no-ticket' | 'no-plan'> {
  const out = await exclusive((s) => {
    const p = current(s, id, now);
    if (p.tickets <= 0) return 'no-ticket' as const;
    if (!(p.subUntil && p.subUntil > now)) return 'no-plan' as const;
    p.tickets -= 1;
    p.usedMicros = 0;
    return stateOf(s, p, now);
  });
  if (typeof out === 'object') await save();
  return out;
}

/** 결제 연동 전이라, 로컬에서 띄웠거나 CC_TEST_PURCHASE=1일 때만 시험 구매를 받는다 */
export function testPurchaseOpen(isPublic: boolean): boolean {
  const flag = (process.env.CC_TEST_PURCHASE || '').toLowerCase();
  if (['1', 'true', 'on', 'yes'].includes(flag)) return true;
  if (['0', 'false', 'off', 'no'].includes(flag)) return false;
  return !isPublic;
}
