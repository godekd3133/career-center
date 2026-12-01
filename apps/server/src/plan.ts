import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 커리어센터 구독: 서버 키로 쓰는 커리어센터 AI의 주간 사용량.
 * - 사용량은 실제로 쓴 토큰을 모델 가격으로 바꿔 센다. 질문 읽어주기와 답 받아쓰기(음성)도 같은 몫에서 센다. 안에서 세는 단위는 "토큰"이고
 *   1토큰은 Opus 입력 토큰 하나 값($4 / 100만)이다. 화면에는 모의면접 몇 번으로 보여 준다.
 * - 이미 시작한 모의면접과 대화는 몫이 떨어져도 끝까지 마치게 조금 넘겨 준다 (admit).
 * - 플랜은 라이트, 플러스, 프로 세 가지이고 주간 한도가 다르다 (프로는 $10 = 250만 토큰).
 * - 한 주는 한국 시간 월요일 0시에 시작한다.
 * - 한도 리셋권을 쓰면 이번 주 사용량이 0으로 돌아간다. 리셋권은 구독 중에만 사고 쓰는 990원짜리 덤이다.
 *   가장 싼 구독(라이트 한 달 4,900원)보다 비싸면 아무도 사지 않으므로 늘 그보다 싸게 둔다.
 * - 구독은 언제든 해지(다음 결제 끄기)할 수 있고, 해지해도 만료일까지는 그대로 쓴다. 만료 전이면 결제 없이 다시 켠다.
 * - 구독하지 않아도 조금은 무료로 쓴다. 이용권을 받은 첫 주는 한 번 제대로 써 볼 만큼, 그 뒤로는 매주 조금씩.
 *   이용권은 누구나 새로 받을 수 있으므로, 구독하지 않은 기기 전체가 한 주에 쓰는 양에도 상한을 둔다.
 * - 기기는 서버가 서명한 이용권(pass)으로 구분한다.
 * - 인앱결제를 붙이기 전이라 가상 결제(store: 'test')만 받는다. 로컬(또는 CC_TEST_PURCHASE=1)에서만 열린다.
 *   결제 수단은 종류(카드, 간편결제 등)만 받고, 가장 최근 결제는 7일 안에 결제 취소(가상 환불)로 되돌린다.
 * 서버에는 이용권 id, 구독 만료일과 해지 여부, 이번 주 사용량, 남은 리셋권, 결제 내역(상품, 값, 결제 수단 종류, 시각)만 저장한다.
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

/**
 * 음성 값. 2026-11-07에 정했다. 출처는 각 회사 가격표(elevenlabs.io/pricing/api, platform.openai.com/docs/pricing, openrouter.ai 모델 화면)이고 넉넉하게 잡았다. 값이 바뀌면 여기를 고친다.
 * OpenRouter가 응답에 실제 청구액(usage.cost)을 주면 그 값을 쓰고, 아니면 이 표로 센다.
 * - 읽어주기는 100만 자당 달러. ElevenLabs 다국어는 1천 자 $0.30(Creator 초과분), OpenAI gpt-4o-mini-tts는 1분 약 $0.015를 한국어 1분 약 330자로 나눠 $50,
 *   OpenRouter 구글 Gemini TTS는 질문 하나(약 90자)에 약 $0.015라 $170.
 * - 받아쓰기는 1분당 달러. ElevenLabs Scribe는 1시간 $0.40, OpenAI는 1분 $0.006.
 * 기기 음성, 서버 안 받아쓰기 모델, 캐시에서 꺼낸 읽어주기는 0이다.
 */
// ElevenLabs Flash와 Turbo는 글자당 크레딧이 다국어 모델의 반이라 따로 센다 (2026-12-01, 스트리밍 읽어주기의 기본 모델)
// 모의면접 몇 번(INTERVIEW_VOICE)은 엔진 이름만 보고 다국어 값으로 넉넉히 어림한다
export const TTS_USD_PER_MCHAR = { elevenlabs: 300, 'elevenlabs-flash': 150, openai: 50, openrouter: 170 } as const;
export const STT_USD_PER_MIN = { elevenlabs: 0.4 / 60, openai: 0.006 } as const;
export type PaidTts = keyof typeof TTS_USD_PER_MCHAR;
export type PaidStt = keyof typeof STT_USD_PER_MIN;
/** 이 글자 수를 읽어 주는 값 (마이크로달러). 유료 엔진이 아니면 0 */
export const ttsMicros = (engine: string, chars: number) => (engine in TTS_USD_PER_MCHAR ? Math.ceil(TTS_USD_PER_MCHAR[engine as PaidTts] * Math.max(0, chars)) : 0);
/** 이 길이(초)를 받아 적는 값 (마이크로달러). 유료 엔진이 아니면 0 */
export const sttMicros = (engine: string, seconds: number) => (engine in STT_USD_PER_MIN ? Math.ceil((STT_USD_PER_MIN[engine as PaidStt] * Math.max(0, seconds) * 1e6) / 60 - 1e-6) : 0);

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
/**
 * 무료 몫 전체에서 이미 시작한 대화를 마치게 남겨 두는 비율.
 * 남은 무료 몫이 이만큼 아래로 내려가면 새 대화는 시작하지 않고, 이어 하는 대화만 상한까지 받는다
 */
const POOL_RESERVE = 0.05;
const SUB_DAYS = 30;
const MAX_PASSES = () => Number(process.env.CC_MAX_PASSES || 50_000);

export type Tier = 'lite' | 'plus' | 'pro';
/** 월 구독 플랜. weeklyUsd는 한 주에 쓸 수 있는 AI 값(달러) */
const PLANS: Record<Tier, { title: string; price: number; weeklyUsd: number }> = {
  lite: { title: '라이트', price: 4900, weeklyUsd: 1 },
  plus: { title: '플러스', price: 19800, weeklyUsd: 3.2 },
  pro: { title: '프로', price: 49800, weeklyUsd: 10 },
};
const TIERS = Object.keys(PLANS) as Tier[];
/** 리셋권 값. 라이트 한 달(4,900원)보다 늘 싸야 한다 (테스트가 확인한다) */
const RESET_PRICE = 990;

const toTokens = (usd: number) => Math.round((usd * 1e6) / MICROS_PER_TOKEN);

export type ProductId = Tier | 'reset';
export const PRODUCT_IDS = ['lite', 'plus', 'pro', 'reset'] as const satisfies readonly ProductId[];

/** 화면에 보여 줄 상품 목록 */
export function products() {
  return {
    plans: TIERS.map((id) => ({ id, title: PLANS[id].title, price: PLANS[id].price, weeklyTokens: toTokens(PLANS[id].weeklyUsd), weeklyInterviews: interviewsOf(PLANS[id].weeklyUsd * 1e6) })),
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

// ───────── 모의면접 몇 번 ─────────

/**
 * 모의면접 한 번(질문 6개)에 드는 평균 양. 남은 몫을 토큰 대신 "모의면접 약 N번"으로 보여 줄 때 쓴다.
 * prompts.ts의 실제 프롬프트에 이력서 3천 자, 회사 조사 결과, 90초 답변(약 500자)을 넣어 재 보면
 * (시스템 프롬프트와 JSON 스키마 포함) 질문 만들기 약 1.1만 자, 답변 평가 약 0.9만 자, 꼬리질문 약 0.2만 자, 마무리 정리 약 1.05만 자다.
 * 질문 6개에 꼬리질문 답 3개를 더하면 평가 9번, 꼬리질문 6번이라 입력은 약 11.5만 자.
 * 한국어는 1자를 1토큰으로 넉넉히 잡고 스키마가 틀려 다시 묻는 경우를 10% 더해 입력 12.6만.
 * 출력은 평가 한 번에 답 약 1,500과 생각(effort medium) 약 1,500, 질문 만들기와 정리가 각 4천쯤이라 10%를 더해 약 4만.
 * 회사 조사는 목표마다 한 번이라 넣지 않았다.
 */
export const INTERVIEW_USAGE = { input_tokens: 126_000, output_tokens: 40_000 } satisfies Usage;
/** 이미 시작한 대화는 몫을 다 써도 이만큼(모의면접 1.5번 값)까지는 넘겨 끝까지 마치게 한다. 길게 하는 면접도 덮게 평균보다 넉넉히 */
const GRACE_INTERVIEWS = 1.5;

/** 커리어센터 AI가 쓰는 모델. 모르면 가장 비싼 값으로 센다 (index.ts가 정한다) */
let costModel = '';
export function setCostModel(model: string) {
  costModel = model;
}
/**
 * 모의면접 한 번에 쓰는 평균 음성. 질문 6개와 꼬리질문 3개를 읽어 주면 9문장 약 800자,
 * 답 9개(90초쯤)에 머뭇거림과 다시 답하기를 더해 받아쓰기 약 12분.
 */
export const INTERVIEW_VOICE = { ttsChars: 800, sttSeconds: 720 };
/** 지금 서버가 쓰는 음성 엔진 (index.ts가 정한다). 정하지 않으면 음성 값은 0 */
let voiceEngines: () => { tts: string; stt: string } = () => ({ tts: 'browser', stt: 'browser' });
export function setVoiceEngines(fn: () => { tts: string; stt: string }) {
  voiceEngines = fn;
}
/** 지금 엔진으로 모의면접 한 번의 음성 값 (마이크로달러) */
export const interviewVoiceMicros = () => {
  const e = voiceEngines();
  return ttsMicros(e.tts, INTERVIEW_VOICE.ttsChars) + sttMicros(e.stt, INTERVIEW_VOICE.sttSeconds);
};
/** 지금 모델과 음성 엔진으로 모의면접 한 번 값 (마이크로달러) */
export const interviewMicros = () => usageMicros(costModel || 'unknown', INTERVIEW_USAGE) + interviewVoiceMicros();
/** 이 값(마이크로달러)으로 모의면접 몇 번을 하는지. 소수 첫째 자리까지 */
const interviewsOf = (micros: number) => Math.floor((Math.max(0, micros) / interviewMicros()) * 10) / 10;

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
  /** 해지해서 만료일 뒤로 다음 결제를 하지 않는지 */
  canceled?: boolean;
  week: string;
  usedMicros: number;
  tickets: number;
  /** 같은 IP나 기기에서 이번 주 이미 첫 주 몫을 여러 번 받아 이 이용권은 첫 주 몫 없이 보통 무료 몫만 받는지 */
  noWelcome?: boolean;
  /** 결제 내역 (새 것이 앞). 가상 결제라 결제 수단 종류만 남기고 카드 번호 같은 값은 받지도 남기지도 않는다 */
  orders?: Order[];
}

/** 가상 결제에서 고르는 결제 수단 종류. 모양만 있고 실제 결제사와 이어지지 않는다 */
export const PAY_METHODS = ['card', 'easy', 'transfer', 'phone'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

interface Order {
  id: string;
  product: ProductId;
  price: number;
  method: PayMethod;
  at: number;
  refundedAt?: number;
  /** 결제 취소하면 되돌릴 결제 전 구독 상태 */
  before: { tier?: Tier; subUntil?: number; canceled?: boolean };
}
/** 결제 취소할 수 있는 기간 */
const REFUND_DAYS = 7;
/** 이용권 하나에 남기는 결제 내역 수 */
const MAX_ORDERS = 50;

export interface OrderView {
  id: string;
  product: ProductId;
  title: string;
  price: number;
  method: PayMethod;
  at: string;
  refundedAt: string | null;
  /** 지금 결제 취소할 수 있는지 (가장 최근 결제이고, 7일 안이고, 리셋권이면 아직 쓰지 않았을 때) */
  refundable: boolean;
}
interface Store {
  passes: Record<string, Pass>;
  /** 이미 처리한 결제 영수증 (같은 결제를 두 번 주지 않게). 영수증 id → 처리 시각 */
  receipts: Record<string, number>;
  /** 이번 주 구독하지 않은 기기 전체가 쓴 양 */
  free?: { week: string; usedMicros: number };
  /** 이번 주 IP와 기기마다 첫 주 몫을 준 이용권 수. 키는 해시라 IP 원문은 남기지 않는다 */
  welcomeGrants?: { week: string; counts: Record<string, number> };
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
    .then(async (s) => {
      store = { passes: s.passes ?? {}, receipts: s.receipts ?? {}, free: s.free, welcomeGrants: s.welcomeGrants };
      // 지난주 IP와 기기 해시는 불러올 때 바로 지운다
      if (dropOldWelcome(store, Date.now())) await save().catch((err) => console.warn('plan prune', (err as Error).message));
      return store;
    });
  return loading;
}

/**
 * 첫 주 몫 상한에 쓰는 IP(/64)와 기기 해시는 이번 주(한국 시간 월요일 0시부터) 것만 둔다.
 * 지난주 것이면 통째로 지운다. 지웠으면 true
 */
function dropOldWelcome(s: Store, now: number): boolean {
  if (!s.welcomeGrants || s.welcomeGrants.week === weekOf(now).week) return false;
  delete s.welcomeGrants;
  return true;
}

/** 지난주 IP와 기기 해시를 지우고 파일에 남긴다. 지웠으면 true */
export function pruneWelcomeGrants(now = Date.now()): Promise<boolean> {
  return exclusive(async (s) => {
    const dropped = dropOldWelcome(s, now);
    if (dropped) await save();
    return dropped;
  });
}

let pruneTimer: ReturnType<typeof setInterval> | null = null;
/** 서버를 켤 때와 1시간마다 지난주 해시를 지운다. 이용권을 새로 받는 사람이 없어도 지워진다 (unref) */
export function startPlanPruner(): void {
  if (pruneTimer) return;
  const run = () => void pruneWelcomeGrants().catch((err) => console.warn('plan prune', (err as Error).message));
  run();
  pruneTimer = setInterval(run, 3600_000);
  pruneTimer.unref();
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
  if (pruneTimer) clearInterval(pruneTimer);
  pruneTimer = null;
  inFlight.clear();
  freeReserved = 0;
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

/** 한 IP(또는 한 기기)가 한 주에 첫 주 몫을 받을 수 있는 이용권 수. 넘으면 이용권은 주되 보통 무료 몫만 준다 */
const welcomePerWeek = () => Math.max(0, Math.floor(usdEnv('CC_WELCOME_PER_WEEK', 3)));
/** 한 주에 기억하는 IP와 기기 수. 넘으면 새 이용권에 첫 주 몫을 주지 않는다 (무료 몫 전체를 지키는 쪽으로) */
const MAX_WELCOME_KEYS = 200_000;

/** IP를 묶는 키. IPv6는 한 집이 /64를 통째로 받으므로 앞 64비트로 묶는다 */
export function ipGroup(ip: string): string {
  const v = ip.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, '');
  if (!v.includes(':')) return v;
  const [head, tail = ''] = v.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = v.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export interface PassOrigin {
  ip?: string;
  device?: string;
}

/**
 * 새 이용권. "id.서명"
 * origin(요청 IP와 x-cc-device)을 주면 같은 IP나 기기가 이번 주 첫 주 몫을 받은 수를 센다.
 * welcomeCap이 켜져 있고 이미 상한만큼 받았으면 이용권은 주되 첫 주 몫 없이 보통 무료 몫만 준다.
 * 이용권을 계속 새로 받아 무료 몫 전체를 혼자 다 쓰지 못하게 한다.
 */
export async function issuePass(origin?: PassOrigin, welcomeCap = false, now = Date.now()): Promise<string> {
  const id = randomBytes(16).toString('base64url');
  const token = `${id}.${await sign(id)}`;
  if (!welcomeCap || !origin) return token;
  const secretKey = await passSecret();
  const keyOf = (kind: string, v: string) => `${kind}:${createHmac('sha256', secretKey).update(`welcome:${kind}:${v}`).digest('base64url').slice(0, 22)}`;
  const keys = [origin.ip ? keyOf('ip', ipGroup(origin.ip)) : '', origin.device ? keyOf('dev', origin.device.slice(0, 200)) : ''].filter(Boolean);
  if (!keys.length) return token;
  await exclusive((s) => {
    const { week } = weekOf(now);
    if (s.welcomeGrants?.week !== week) s.welcomeGrants = { week, counts: {} };
    const counts = s.welcomeGrants.counts;
    const cap = welcomePerWeek();
    const full = keys.some((k) => (counts[k] ?? 0) >= cap) || (keys.some((k) => !(k in counts)) && Object.keys(counts).length >= MAX_WELCOME_KEYS);
    if (full) {
      current(s, id, now).noWelcome = true;
    } else {
      for (const k of keys) counts[k] = (counts[k] ?? 0) + 1;
    }
  });
  await save();
  return token;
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
  /** 만료일에 다음 결제가 이어지는지. 해지했으면 false */
  renews: boolean;
  limitTokens: number;
  usedTokens: number;
  leftTokens: number;
  /** 남은 몫으로 모의면접 몇 번을 하는지 (소수 첫째 자리) */
  leftInterviews: number;
  limitInterviews: number;
  resetAt: string;
  tickets: number;
}

function current(s: Store, id: string, now: number): Pass {
  const { week } = weekOf(now);
  let p = s.passes[id];
  if (!p) {
    // 너무 많으면 쓰지 않는 이용권(구독도, 리셋권도 없는 것)부터 버린다
    if (Object.keys(s.passes).length >= MAX_PASSES()) {
      // 첫 주 몫 없이 받은 이번 주 이용권은 남겨 둔다 (버리면 다시 첫 주 몫을 받는다)
      for (const [k, v] of Object.entries(s.passes)) if (!(v.subUntil && v.subUntil > now) && !v.tickets && !(v.noWelcome && v.week === week)) delete s.passes[k];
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
  const welcome = !tier && !p.noWelcome && weekOf(p.createdAt).week === p.week;
  const limitTokens = toTokens(tier ? PLANS[tier].weeklyUsd : welcome ? freeFirstWeekUsd() : freeWeeklyUsd());
  // 무료 몫 전체가 바닥나면(이어 하는 대화 몫만 남으면) 구독하지 않은 기기는 다음 주까지 새로 시작하지 않는다
  const poolEmpty = !tier && freePool(s, now).usedMicros >= freePoolUsd() * 1e6 * (1 - POOL_RESERVE);
  const usedTokens = poolEmpty ? limitTokens : Math.min(limitTokens, Math.ceil(p.usedMicros / MICROS_PER_TOKEN));
  const leftTokens = Math.max(0, limitTokens - usedTokens);
  return {
    plan: tier ?? 'free',
    welcome,
    subUntil: sub ? new Date(p.subUntil!).toISOString() : null,
    renews: sub && !p.canceled,
    limitTokens,
    usedTokens,
    leftTokens,
    leftInterviews: interviewsOf(leftTokens * MICROS_PER_TOKEN),
    limitInterviews: interviewsOf(limitTokens * MICROS_PER_TOKEN),
    resetAt: new Date(weekOf(now).resetAt).toISOString(),
    tickets: p.tickets,
  };
}

export function planState(id: string, now = Date.now()): Promise<PlanState> {
  return exclusive((s) => stateOf(s, current(s, id, now), now));
}

export type Admit = 'ok' | 'need-plan' | 'tired';

/**
 * 커리어센터 AI 요청을 받을지.
 * - 새로 시작하는 일(질문 만들기, 첫 대화 등)은 이번 주 몫이 남아 있어야 한다.
 * - 이미 시작한 모의면접과 대화(continuing)는 몫을 다 써도 모의면접 1.5번 값까지 넘겨 끝까지 마치게 한다.
 *   넘긴 양도 쓴 양에 들어가고 다음 주 월요일에 함께 비워진다.
 * - 구독하지 않은 기기 전체의 주간 상한은 넘기지 않는다. 새 시작은 상한의 95%에서 막아 이어 하는 대화 몫을 남겨 둔다.
 */
export function admit(id: string, continuing: boolean, now = Date.now()): Promise<Admit> {
  return exclusive((s) => decide(s, id, continuing, now));
}

function decide(s: Store, id: string, continuing: boolean, now: number): Admit {
  const p = current(s, id, now);
  const st = stateOf(s, p, now);
  if (st.limitTokens === 0) return 'need-plan';
  const sub = !!p.subUntil && p.subUntil > now;
  // 아직 끝나지 않은 요청이 잡아 둔 값도 쓴 것으로 본다. 동시에 여러 요청을 보내 한도를 넘지 못하게
  const reserved = inFlight.get(id)?.micros ?? 0;
  const pool = sub ? 0 : freePool(s, now).usedMicros + freeReserved;
  if (!continuing) {
    if (!sub && pool >= freePoolUsd() * 1e6 * (1 - POOL_RESERVE)) return 'tired';
    return st.leftTokens * MICROS_PER_TOKEN - reserved > 0 ? 'ok' : 'tired';
  }
  if (!sub && pool >= freePoolUsd() * 1e6) return 'tired';
  return p.usedMicros + reserved < st.limitTokens * MICROS_PER_TOKEN + GRACE_INTERVIEWS * interviewMicros() ? 'ok' : 'tired';
}

/** 쓴 만큼 더한다 */
export async function chargeUsage(id: string, micros: number, now = Date.now()): Promise<void> {
  if (micros <= 0) return;
  await exclusive((s) => addTo(s, id, micros, now));
  await save();
}

function addTo(s: Store, id: string, micros: number, now: number) {
  if (micros <= 0) return;
  const p = current(s, id, now);
  p.usedMicros += micros;
  if (!(p.subUntil && p.subUntil > now)) freePool(s, now).usedMicros += micros;
}

// ───────── 동시에 도는 요청 ─────────

/** 이용권 하나가 동시에 돌릴 수 있는 커리어센터 AI 요청 수 */
export const MAX_IN_FLIGHT = 3;
/** 요청을 받을 때 미리 잡아 두는 값 (모의면접 한 번의 15분의 1, 답 평가 한 번쯤). 끝나면 실제로 쓴 양으로 바꾼다 */
export const reserveMicros = () => Math.ceil(interviewMicros() / 15);
/** 이용권마다 아직 끝나지 않은 요청 수와 잡아 둔 값. 서버 메모리에만 둔다 */
const inFlight = new Map<string, { count: number; micros: number }>();
/** 구독하지 않은 기기들이 잡아 둔 값의 합 (무료 몫 전체) */
let freeReserved = 0;

export type Ticket = { verdict: 'need-plan' | 'tired' | 'busy' } | { verdict: 'ok'; settle: (micros: number) => Promise<void> };

/**
 * 커리어센터 AI 요청을 받으면서 값을 미리 잡아 둔다 (admit + 예약).
 * 남은 몫은 끝나지 않은 요청이 잡아 둔 값을 뺀 만큼으로 보고, 한 이용권이 동시에 MAX_IN_FLIGHT개까지만 돌린다.
 * 받으면 settle(쓴 값)을 꼭 한 번 불러 잡아 둔 값을 풀고 실제로 쓴 양을 더한다.
 */
export function begin(id: string, continuing: boolean, now = Date.now()): Promise<Ticket> {
  return exclusive((s): Ticket => {
    const f = inFlight.get(id) ?? { count: 0, micros: 0 };
    if (f.count >= MAX_IN_FLIGHT) return { verdict: 'busy' };
    const verdict = decide(s, id, continuing, now);
    if (verdict !== 'ok') return { verdict };
    const p = current(s, id, now);
    const free = !(p.subUntil && p.subUntil > now);
    const r = reserveMicros();
    f.count += 1;
    f.micros += r;
    inFlight.set(id, f);
    if (free) freeReserved += r;
    let settled = false;
    return {
      verdict: 'ok',
      settle: async (micros: number) => {
        if (settled) return;
        settled = true;
        // 잡아 둔 값을 푸는 일과 쓴 양을 더하는 일을 한 번에 해서 그 사이에 몫이 비어 보이지 않게 한다
        await exclusive((st) => {
          const g = inFlight.get(id);
          if (g) {
            g.count -= 1;
            g.micros -= r;
            if (g.count <= 0) inFlight.delete(id);
          }
          if (free) freeReserved = Math.max(0, freeReserved - r);
          addTo(st, id, micros, Date.now());
        });
        if (micros > 0) await save();
      },
    };
  });
}

/**
 * 결제가 끝난 상품을 이용권에 준다. 같은 영수증은 한 번만 준다.
 * 같은 플랜을 다시 사면 한 달을 늘리고, 다른 플랜으로 바꾸면 바로 바뀌고 오늘부터 한 달이다.
 */
export async function grant(id: string, product: ProductId, receipt: string, now = Date.now(), method: PayMethod = 'card'): Promise<PlanState | 'no-plan'> {
  const out = await exclusive((s) => {
    const p = current(s, id, now);
    if (s.receipts[receipt]) return stateOf(s, p, now);
    // 리셋권은 구독 중에만 판다 (구독하지 않으면 쓸 수 없으니 사게 두지 않는다)
    if (product === 'reset' && !(p.subUntil && p.subUntil > now)) return 'no-plan' as const;
    s.receipts[receipt] = now;
    const price = product === 'reset' ? RESET_PRICE : PLANS[product].price;
    p.orders = [{ id: randomBytes(9).toString('base64url'), product, price, method, at: now, before: { tier: p.tier, subUntil: p.subUntil, canceled: p.canceled } }, ...(p.orders ?? [])].slice(0, MAX_ORDERS);
    // 영수증 기록은 40일이 지나면 버린다
    for (const [k, at] of Object.entries(s.receipts)) if (at < now - 40 * DAY) delete s.receipts[k];
    if (product === 'reset') p.tickets += 1;
    else {
      const active = !!p.subUntil && p.subUntil > now;
      p.subUntil = (active && p.tier === product ? p.subUntil! : now) + SUB_DAYS * DAY;
      p.tier = product;
      // 새로 결제했으면 다음 결제도 다시 이어진다
      p.canceled = false;
    }
    return stateOf(s, p, now);
  });
  if (typeof out === 'object') await save();
  return out;
}

/**
 * 구독 해지(cancel=true) 또는 다시 켜기(false). 해지해도 만료일까지는 그대로 쓰고, 그 뒤로 결제하지 않는다.
 * 구독 중이 아니면 'no-plan'. 만료가 지난 뒤 다시 쓰려면 새로 결제한다.
 */
export async function setCanceled(id: string, cancel: boolean, now = Date.now()): Promise<PlanState | 'no-plan'> {
  const out = await exclusive((s) => {
    const p = current(s, id, now);
    if (!(p.subUntil && p.subUntil > now)) return 'no-plan' as const;
    p.canceled = cancel;
    return stateOf(s, p, now);
  });
  if (typeof out === 'object') await save();
  return out;
}

/** 결제 취소할 수 있는 결제: 취소하지 않은 것 가운데 가장 최근 결제만, 7일 안에, 리셋권이면 아직 남아 있을 때 */
function refundableOrder(p: Pass, now: number): Order | null {
  const last = (p.orders ?? []).find((o) => !o.refundedAt);
  if (!last || last.at < now - REFUND_DAYS * DAY) return null;
  if (last.product === 'reset' && p.tickets <= 0) return null;
  return last;
}

const viewOf = (p: Pass, o: Order, now: number): OrderView => ({
  id: o.id,
  product: o.product,
  title: o.product === 'reset' ? '주간 한도 리셋권' : `${PLANS[o.product].title} 플랜 한 달`,
  price: o.price,
  method: o.method,
  at: new Date(o.at).toISOString(),
  refundedAt: o.refundedAt ? new Date(o.refundedAt).toISOString() : null,
  refundable: refundableOrder(p, now)?.id === o.id,
});

/** 이 이용권의 결제 내역 (새 것이 앞) */
export function orderHistory(id: string, now = Date.now()): Promise<OrderView[]> {
  return exclusive((s) => {
    const p = current(s, id, now);
    return (p.orders ?? []).map((o) => viewOf(p, o, now));
  });
}

/**
 * 결제 취소(가상 환불). 가장 최근 결제만 되돌린다: 플랜이면 결제 전 구독 상태로, 리셋권이면 한 장을 뺀다.
 * 최근 것부터 하나씩만 되돌리므로 남겨 둔 결제 전 상태가 늘 맞는다.
 */
export async function refund(id: string, orderId: string, now = Date.now()): Promise<PlanState | 'not-found' | 'not-refundable'> {
  const out = await exclusive((s) => {
    const p = current(s, id, now);
    const o = (p.orders ?? []).find((x) => x.id === orderId);
    if (!o) return 'not-found' as const;
    if (refundableOrder(p, now)?.id !== o.id) return 'not-refundable' as const;
    o.refundedAt = now;
    if (o.product === 'reset') p.tickets -= 1;
    else {
      p.tier = o.before.tier;
      p.subUntil = o.before.subUntil;
      p.canceled = o.before.canceled;
    }
    return stateOf(s, p, now);
  });
  if (typeof out === 'object') await save();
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
