import type { WarmSource } from './scope.ts';

/**
 * 캐시 데우기의 순수한 규칙 (큐, 하루와 시간당 상한, 공공 API 예산, 사용자 먼저).
 * 시간과 상태를 모두 인자로 받아 테스트할 수 있게 둔다. 실제로 돌리는 쪽은 ./index.ts
 */

export interface WarmItem {
  /** 같은 회사인지 보는 이름표 (companyKey) */
  key: string;
  name: string;
  /** 공고의 근무 지역. 이름이 같은 회사가 여러 곳일 때 좁히는 데 쓴다 */
  location: string;
  /** 공고 주소 (로고 찾을 때 홈페이지 알아보는 데 쓴다) */
  url: string;
}

export interface WarmLimits {
  /** 하루에 데우는 회사 수 */
  daily: number;
  /** 한 시간에 데우는 회사 수 (한꺼번에 몰리지 않게) */
  hourly: number;
  /** 회사 사이 간격 */
  gapMs: number;
  /** 마지막 사용자 요청이 끝나고 이만큼 조용해야 시작한다 */
  idleMs: number;
  queueMax: number;
  /** 키별 하루 호출 한도 중 데우기가 쓸 수 있는 몫 (0~1) */
  share: number;
  /** 공공 API 키의 하루 호출 한도 */
  keyDaily: Record<WarmSource, number>;
  /** 회사 하나를 데울 때 넉넉히 잡은 호출 수. 이만큼 남아 있어야 시작한다 (중간에 끊겨 버리는 호출이 없게) */
  perCompany: Record<WarmSource, number>;
}

const num = (v: string | undefined, fallback: number, min = 0) => {
  const n = Number(v);
  return v !== undefined && v !== '' && Number.isFinite(n) && n >= min ? n : fallback;
};

/**
 * 기본값 근거
 * - 국민연금(공공데이터포털 개발 계정)은 API마다 하루 10,000건, 전자공시는 키마다 하루 20,000건.
 * - 회사 하나에 국민연금 30건 안팎(검색 1~10쪽, 최근 12달 입퇴사와 가입자 수), 전자공시 5건 안팎.
 * - 데우기는 그중 30%만 쓴다 (국민연금 3,000건이면 회사 100곳쯤). 나머지 70%는 사용자 몫.
 * - 원문 읽기 서버는 같은 무료 서버라 하루 60번만.
 * - 무료 서버(하루 CPU 60분)라 하루 300곳, 시간당 40곳, 회사 사이 1.5초로 천천히.
 */
export function warmLimits(env: NodeJS.ProcessEnv = process.env): WarmLimits {
  return {
    daily: num(env.CC_WARM_DAILY, 300),
    hourly: num(env.CC_WARM_HOURLY, 40),
    gapMs: num(env.CC_WARM_GAP_MS, 1500, 200),
    idleMs: num(env.CC_WARM_IDLE_MS, 2000),
    queueMax: num(env.CC_WARM_QUEUE, 500, 1),
    share: Math.min(1, num(env.CC_WARM_SHARE, 0.3)),
    keyDaily: { nps: num(env.CC_NPS_DAILY_LIMIT, 10_000), dart: num(env.CC_DART_DAILY_LIMIT, 20_000), reader: num(env.CC_WARM_READER_DAILY, 200) },
    perCompany: { nps: 40, dart: 35, reader: 2 },
  };
}

/** 켜져 있는지: CC_WARM=0이면 끔, 1이면 켬, 없으면 공개 서버에서만 (로컬 개발과 테스트는 끔) */
export function warmEnabled(env: NodeJS.ProcessEnv, isPublic: boolean): boolean {
  const flag = (env.CC_WARM || '').toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(flag)) return false;
  if (['1', 'true', 'on', 'yes'].includes(flag)) return true;
  return isPublic && !env.NODE_TEST_CONTEXT;
}

// ───────── 큐 ─────────

/** 같은 회사는 한 번만, 길이 상한을 넘으면 새로 온 것을 버린다 (먼저 온 것이 먼저) */
export class WarmQueue {
  private items: WarmItem[] = [];
  private keys = new Set<string>();
  constructor(private max: number) {}
  get size() {
    return this.items.length;
  }
  has(key: string) {
    return this.keys.has(key);
  }
  /** 넣었으면 true */
  add(item: WarmItem): boolean {
    if (!item.key || this.keys.has(item.key) || this.items.length >= this.max) return false;
    this.items.push(item);
    this.keys.add(item.key);
    return true;
  }
  take(): WarmItem | undefined {
    const item = this.items.shift();
    if (item) this.keys.delete(item.key);
    return item;
  }
}

// ───────── 하루 기록 ─────────

export interface CallCount {
  /** 오늘 이 키로 나간 전체 호출 (사용자 요청 포함, 이 서버가 센 것) */
  all: number;
  /** 그중 데우기가 쓴 것 */
  warm: number;
}
export interface WarmState {
  /** 한국 날짜 (공공데이터포털 한도는 한국 자정에 다시 찬다) */
  day: string;
  /** 오늘 데운 회사 수 */
  companies: number;
  /** 시각(YYYY-MM-DDTHH)별 데운 회사 수 */
  hours: Record<string, number>;
  calls: Record<WarmSource, CallCount>;
  /** 실패한 회사 → 시각. 하루 동안 다시 하지 않는다 */
  failed: Record<string, number>;
  /** 데운 회사 → 시각. 캐시(30일)가 살아 있는 동안 다시 하지 않는다 */
  done: Record<string, number>;
}

const DAY = 24 * 3600_000;
export const DONE_TTL = 30 * DAY;
const MAX_MARKS = 5000;

const kst = (now: number) => new Date(now + 9 * 3600_000).toISOString();
export const kstDay = (now: number) => kst(now).slice(0, 10);
const hourKey = (now: number) => kst(now).slice(0, 13);
const zero = (): Record<WarmSource, CallCount> => ({ nps: { all: 0, warm: 0 }, dart: { all: 0, warm: 0 }, reader: { all: 0, warm: 0 } });

export function emptyState(now: number): WarmState {
  return { day: kstDay(now), companies: 0, hours: {}, calls: zero(), failed: {}, done: {} };
}

/** 날이 바뀌었으면 하루 수를 새로 세고, 지난 표시는 지운다 (실패 하루, 데운 것 30일, 너무 많으면 오래된 것부터) */
export function rollState(s: WarmState, now: number): WarmState {
  const prune = (m: Record<string, number>, ttl: number) => Object.fromEntries(Object.entries(m).filter(([, at]) => now - at < ttl).sort((a, b) => b[1] - a[1]).slice(0, MAX_MARKS));
  const day = kstDay(now);
  const base = s.day === day ? s : { ...s, day, companies: 0, hours: {}, calls: zero() };
  const hour = hourKey(now);
  return { ...base, hours: base.hours[hour] ? { [hour]: base.hours[hour] } : {}, failed: prune(base.failed, DAY), done: prune(base.done, DONE_TTL) };
}

/** 읽어 온 파일이 이상해도 쓸 수 있게 */
export function parseState(raw: unknown, now: number): WarmState {
  const s = emptyState(now);
  if (!raw || typeof raw !== 'object') return s;
  const r = raw as Partial<WarmState>;
  const nums = (m: unknown) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Record<string, number>;
  const calls = zero();
  for (const k of Object.keys(calls) as WarmSource[]) {
    const c = (r.calls as Record<string, Partial<CallCount>> | undefined)?.[k];
    calls[k] = { all: Number(c?.all) || 0, warm: Number(c?.warm) || 0 };
  }
  return rollState({ day: typeof r.day === 'string' ? r.day : s.day, companies: Number(r.companies) || 0, hours: nums(r.hours), calls, failed: nums(r.failed), done: nums(r.done) }, now);
}

// ───────── 한도 ─────────

/** 데우기가 이 API를 need번 더 불러도 되는지: 데우기 몫(share) 안이고, 키 한도의 90%를 넘지 않을 때 */
export function budgetAllows(s: WarmState, source: WarmSource, limits: WarmLimits, need = 1): boolean {
  const limit = limits.keyDaily[source];
  const c = s.calls[source];
  return c.warm + need <= Math.floor(limit * limits.share) && c.all + need <= Math.floor(limit * 0.9);
}

export type StartVerdict = { ok: true } | { ok: false; reason: 'daily' | 'hourly' | 'budget' };
/** 회사 하나를 새로 데워도 되는지. sources는 이 서버에 키가 있는 공공 API */
export function canStart(s: WarmState, now: number, limits: WarmLimits, sources: WarmSource[]): StartVerdict {
  if (s.companies >= limits.daily) return { ok: false, reason: 'daily' };
  if ((s.hours[hourKey(now)] ?? 0) >= limits.hourly) return { ok: false, reason: 'hourly' };
  if (sources.some((src) => !budgetAllows(s, src, limits, limits.perCompany[src]))) return { ok: false, reason: 'budget' };
  return { ok: true };
}

/** 이 회사를 건너뛸지: 하루 안에 실패했거나 30일 안에 데웠으면 */
export function skipKey(s: WarmState, key: string, now: number): 'failed' | 'done' | null {
  if (s.failed[key] !== undefined && now - s.failed[key] < DAY) return 'failed';
  if (s.done[key] !== undefined && now - s.done[key] < DONE_TTL) return 'done';
  return null;
}

export function countCompany(s: WarmState, now: number): WarmState {
  const h = hourKey(now);
  return { ...s, companies: s.companies + 1, hours: { ...s.hours, [h]: (s.hours[h] ?? 0) + 1 } };
}

/** 사용자 요청이 없고 마지막 요청이 끝난 지 idleMs가 지났으면 데우기 차례 */
export function userIdle(inflight: number, lastActivity: number, now: number, idleMs: number): boolean {
  return inflight <= 0 && now - lastActivity >= idleMs;
}

/** 다음 회사까지 기다릴 시간: 시간당 상한에 걸렸으면 다음 시각까지, 하루 상한이나 예산이면 한국 자정까지 */
export function waitAfter(verdict: StartVerdict, now: number, gapMs: number): number {
  if (verdict.ok) return gapMs;
  const k = new Date(now + 9 * 3600_000);
  if (verdict.reason === 'hourly') return (60 - k.getUTCMinutes()) * 60_000 - k.getUTCSeconds() * 1000 + 1000;
  const midnight = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1) - 9 * 3600_000;
  return midnight - now + 1000;
}

/** 공고 목록에서 데울 회사를 고른다: 위에 보이는 것부터, 한 번에 max곳까지, 같은 회사는 한 번 */
export function pickCompanies<J extends { company: string; location?: string; url?: string }>(jobs: readonly J[], keyOf: (company: string) => string, max: number): WarmItem[] {
  const seen = new Set<string>();
  const out: WarmItem[] = [];
  for (const j of jobs) {
    const name = (j.company || '').trim();
    const key = name ? keyOf(name) : '';
    if (!key || key.length < 2 || name.length > 120 || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name, location: (j.location ?? '').slice(0, 200), url: (j.url ?? '').slice(0, 600) });
    if (out.length >= max) break;
  }
  return out;
}
