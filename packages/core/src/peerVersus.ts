import { josa } from './growth.ts';
import { clampPrep, friendlyTop, type PrepCounts, prepScore } from './peer.ts';
import { standingValue, strengthTables } from './peerStanding.ts';
import { clampStrength, STRENGTH_COPY, STRENGTH_KEYS, STRENGTH_RANGE, type StrengthKey, type StrengthResult, type StrengthValues } from './peerStrength.ts';

/**
 * 앞에 있는 사람과 나를 대놓고 견주기.
 * - 상위 10%와 나란히: 항목마다 나, 평균, 상위 10%의 평균
 * - 한 칸 올라가려면: 가장 적게 올려도 다음 칸(5, 10, 20, 30, 50)으로 가는 항목 하나와 필요한 값
 * - 나와 자리가 비슷한 지원자 몇 명(평균): 항목마다 누가 앞서는지와 준비한 양
 * - 면접까지 남은 날이 비슷한 사람들의 준비량 곡선
 * 숫자는 부풀리지 않는다. 한 사람의 값은 보여 주지 않고 늘 여러 명의 평균만 보여 준다.
 * 서버(apps/server/src/peerQuestions.ts)와 웹이 같은 계산을 쓴다.
 */

const LOWER_BETTER: ReadonlySet<StrengthKey> = new Set<StrengthKey>(['fillers', 'startFast']);
const better = (k: StrengthKey, a: number, b: number) => (LOWER_BETTER.has(k) ? a < b : a > b);

/** 상위 몇 % 칸 */
export const TIERS = [5, 10, 20, 30, 50] as const;

/** 지금 칸 (50% 밖이면 5 단위 그대로) */
export const tierOf = (top: number) => friendlyTop(top) ?? top;

/** 한 칸 위 (상위 5%면 null) */
export function nextTier(top: number): number | null {
  const now = tierOf(top);
  return [...TIERS].reverse().find((t) => t < now) ?? null;
}

// ───────── 항목 하나: 상위 10% 평균과 다음 칸에 필요한 값 ─────────

export interface StrengthEdge {
  /** 다른 사람 중 상위 10%의 평균 (반올림) */
  top10: number;
  /** 다음 칸과 그 칸에 들려면 필요한 값. 이미 상위 5%거나 계산할 수 없으면 null */
  next: { top: number; need: number } | null;
}

/**
 * topPercent(v, others) <= T 가 되는 가장 낮은 v (좋은 쪽으로 뒤집은 값).
 * topPercent = ceil((앞선 사람 + 1) / (n + 1) x 100 / 5) x 5 이므로, 앞선 사람이 floor(T(n+1)/100) - 1명 이하면 된다.
 */
function needFor(sortedGood: number[], tier: number): number | null {
  const n = sortedGood.length;
  const allowed = Math.floor((tier * (n + 1)) / 100) - 1;
  if (allowed < 0 || !n) return null;
  if (allowed >= n) return sortedGood[0];
  return sortedGood[n - 1 - allowed];
}

export function strengthEdge(key: StrengthKey, top: number, others: number[]): StrengthEdge {
  const flip = LOWER_BETTER.has(key) ? -1 : 1;
  const good = others.map((o) => o * flip).sort((a, b) => a - b);
  const k = Math.max(1, Math.round(good.length * 0.1));
  const best = good.slice(-k);
  const top10 = clampStrength(key, (best.reduce((n, x) => n + x, 0) / Math.max(1, best.length)) * flip) ?? 0;
  const t = nextTier(top);
  const raw = t === null ? null : needFor(good, t);
  const need = raw === null ? null : clampStrength(key, raw * flip);
  return { top10, next: t !== null && need !== undefined && need !== null ? { top: t, need } : null };
}

const fmtVal = (key: StrengthKey, v: number) => {
  if (key === 'timeOk' || key === 'cardNumbers') return `${Math.round(v * 100)}%`;
  if (key === 'fillers') return `1분에 ${v}번`;
  if (key === 'startFast') return `${v}초`;
  if (key === 'cards') return `${v}장`;
  return `${v.toFixed(1)}점`;
};
export const strengthValueText = fmtVal;
/** 값 뒤 조사: 55%로, 2.2점으로 */
const ro = (t: string) => (t.endsWith('%') ? `${t}로` : `${t}으로`);
/** 값 뒤 "이에요/예요": 55%예요, 2.2점이에요 */
const ieyo = (t: string) => (t.endsWith('%') ? `${t}예요` : `${t}이에요`);

// ───────── 상위 10%와 나란히 ─────────

export interface VersusRow {
  key: StrengthKey;
  mine: number;
  avg: number;
  top10: number;
  /** 지금 칸 */
  tier: number;
  /** 상위 10%와 벌어진 정도 0~1 (범위로 나눈 값). 상위 10%보다 앞서면 0 */
  gap: number;
}

/** 내 값과 순위가 있는 항목을 상위 10%와 견준다. 많이 벌어진 순 */
export function versusRows(values: StrengthValues, ranks: StrengthResult['ranks']): VersusRow[] {
  return STRENGTH_KEYS.flatMap((key) => {
    const r = ranks[key];
    const mine = values[key];
    if (!r || mine === undefined || typeof r.top10 !== 'number') return [];
    const range = STRENGTH_RANGE[key].max - STRENGTH_RANGE[key].min || 1;
    const gap = better(key, r.top10, mine) ? Math.abs(r.top10 - mine) / range : 0;
    return [{ key, mine, avg: r.avg, top10: r.top10, tier: tierOf(r.top), gap }];
  }).sort((a, b) => b.gap - a.gap);
}

/** "상위 10%는 2.6점, 나는 1.9점이에요" */
export function versusLine(r: VersusRow): string {
  if (r.gap === 0) return `상위 10% 평균 ${fmtVal(r.key, r.top10)}보다 내가 앞서요. 나는 ${ieyo(fmtVal(r.key, r.mine))}`;
  return `상위 10%는 ${fmtVal(r.key, r.top10)}, 나는 ${ieyo(fmtVal(r.key, r.mine))}`;
}

// ───────── 한 칸 올라가려면 ─────────

export interface NextTierPick {
  key: StrengthKey;
  mine: number;
  need: number;
  from: number;
  to: number;
}

/** 가장 적게 올려도 다음 칸으로 가는 항목 하나 (범위로 나눠 견준다). 모두 상위 5%거나 없으면 null */
export function nextTierPick(values: StrengthValues, ranks: StrengthResult['ranks']): NextTierPick | null {
  let best: (NextTierPick & { cost: number }) | null = null;
  for (const key of STRENGTH_KEYS) {
    const r = ranks[key];
    const mine = values[key];
    if (!r?.next || mine === undefined) continue;
    const range = STRENGTH_RANGE[key].max - STRENGTH_RANGE[key].min || 1;
    const cost = Math.abs(r.next.need - mine) / range;
    if (!better(key, r.next.need, mine)) continue;
    if (!best || cost < best.cost) best = { key, mine, need: r.next.need, from: tierOf(r.top), to: r.next.top, cost };
  }
  if (!best) return null;
  const { cost: _cost, ...pick } = best;
  return pick;
}

/** "결과를 숫자나 장면으로 말하기를 1.9점에서 2.2점으로 올리면 상위 30%에서 20%로 올라가요" */
export function nextTierLine(p: NextTierPick): string {
  // "1분에 1.5번에서 1번으로": 단위 앞말은 한 번만
  const to = fmtVal(p.key, p.need).replace(/^1분에 /, '');
  return `${STRENGTH_COPY[p.key].label}를 ${fmtVal(p.key, p.mine)}에서 ${ro(to)}${LOWER_BETTER.has(p.key) ? ' 줄이면' : ' 올리면'} 상위 ${p.from}%에서 ${p.to}%로 올라가요`;
}

// ───────── 나와 자리가 비슷한 지원자 ─────────

/** 자리가 비슷한 사람 몇 명을 묶어 평균으로만 보여 준다 (한 사람의 값을 드러내지 않으려고) */
export const RIVAL_SIZE = 5;

export interface PrepTotals {
  interviews: number;
  retries: number;
}

export interface RivalGroup {
  people: number;
  /** 그 사람들의 항목별 평균 */
  values: StrengthValues;
  /** 그 사람들이 지금까지 한 준비 (공고를 여럿 준비하면 더한 것의 평균). 준비 기록을 나눈 사람이 모자라면 null */
  prep: PrepTotals | null;
  /** 내가 지금까지 한 준비 (서버가 내 줄을 더한 것). 없으면 null */
  myPrep: PrepTotals | null;
}

/** 종합 값이 나와 가장 가까운 사람들. 종합 값을 낼 수 없으면 빈 목록 */
export function nearestByStanding<T extends { values: StrengthValues }>(mine: StrengthValues, others: T[], size = RIVAL_SIZE): T[] {
  const tables = strengthTables(others.map((o) => o.values));
  const me = standingValue(mine, tables);
  if (me === null) return [];
  return others
    .flatMap((o) => {
      const v = standingValue(o.values, tables);
      return v === null ? [] : [{ o, d: Math.abs(v - me) }];
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, size)
    .map((x) => x.o);
}

/** 여러 사람 값의 항목별 평균 (그 항목을 가진 사람이 3명 넘을 때만) */
export function averageValues(rows: StrengthValues[]): StrengthValues {
  const out: StrengthValues = {};
  for (const k of STRENGTH_KEYS) {
    const xs = rows.flatMap((r) => (typeof r[k] === 'number' ? [r[k] as number] : []));
    if (xs.length >= 3) {
      const v = clampStrength(k, xs.reduce((n, x) => n + x, 0) / xs.length);
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}

/** 공고 여러 개의 준비한 양을 더한다 */
export function totalPrep(rows: PrepCounts[]): PrepTotals {
  return rows.reduce<PrepTotals>(
    (t, r) => {
      const c = clampPrep(r);
      return { interviews: t.interviews + c.interviews, retries: t.retries + c.retries };
    },
    { interviews: 0, retries: 0 },
  );
}

export interface RivalItem {
  key: StrengthKey;
  mine: number;
  theirs: number;
  ahead: boolean;
  same: boolean;
}

export function rivalItems(values: StrengthValues, rival: RivalGroup): RivalItem[] {
  return STRENGTH_KEYS.flatMap((key) => {
    const mine = values[key];
    const theirs = rival.values[key];
    if (mine === undefined || theirs === undefined) return [];
    return [{ key, mine, theirs, ahead: better(key, mine, theirs), same: mine === theirs }];
  });
}

export function rivalWho(rival: Pick<RivalGroup, 'people'>): string {
  return `나와 자리가 비슷한 지원자 ${rival.people}명`;
}

/** "나와 자리가 비슷한 지원자 5명과 견주면 8개 항목 중 5개에서 앞서요" */
export function rivalHeadline(items: RivalItem[], rival: RivalGroup): string {
  const ahead = items.filter((i) => i.ahead).length;
  const behind = items.filter((i) => !i.ahead && !i.same).length;
  const same = items.length - ahead - behind;
  const who = rivalWho(rival);
  if (behind === items.length) return `${who}과 견주면 ${items.length}개 항목 모두 내가 뒤처져 있어요`;
  if (ahead === items.length) return `${who}과 견주면 ${items.length}개 항목 모두 내가 앞서요`;
  const parts = [ahead ? `${ahead}개에서 앞서고` : '', behind ? `${behind}개에서 뒤처지고` : '', same ? `${same}개는 비슷해요` : ''].filter(Boolean);
  // 마지막 조각의 말끝을 맺는다
  const last = parts.length - 1;
  parts[last] = parts[last].replace(/앞서고$/, '앞서요').replace(/뒤처지고$/, '뒤처져요');
  return `${who}과 견주면 ${items.length}개 항목 중 ${parts.join(' ')}`;
}

/** 준비한 양 한 줄과 뒤처졌을 때 권할 것. 견줄 수 없으면 null */
export function rivalPrepLine(rival: RivalGroup): { text: string; behind: boolean } | null {
  if (!rival.prep || !rival.myPrep) return null;
  const who = rivalWho(rival);
  const t = rival.prep;
  const m = rival.myPrep;
  const behind = t.interviews * 3 + t.retries > m.interviews * 3 + m.retries;
  return {
    text: `${who}은 지금까지 모의면접 평균 ${t.interviews}번, 다시 답하기 ${t.retries}번을 했어요. 나는 ${m.interviews}번, ${m.retries}번이에요`,
    behind,
  };
}

// ───────── 면접까지 남은 날로 본 준비량 곡선 ─────────

/** 남은 날 묶음: 이 날 이하면 그 묶음 */
export const PACE_CURVE_DAYS = [1, 3, 7, 14, 30] as const;

export function paceBucket(daysLeft: number): number {
  return PACE_CURVE_DAYS.findIndex((d) => daysLeft <= d);
}

export interface PaceCurvePoint {
  /** 이 묶음의 끝 날 (D-1, D-3, D-7, D-14, D-30) */
  days: number;
  people: number;
  avgInterviews: number;
  avgRetries: number;
}

export interface PaceCurve {
  /** 사람이 넉넉한 묶음만, 면접에서 먼 순 */
  points: PaceCurvePoint[];
  mine: { days: number; interviews: number; retries: number };
}

/** 묶음마다 다른 사람들의 평균. 사람 수는 부르는 쪽이 센다 */
export function pacePoint(days: number, people: number, counts: PrepCounts[]): PaceCurvePoint {
  const avg = (k: 'interviews' | 'retries') => Math.round((counts.reduce((n, c) => n + clampPrep(c)[k], 0) / Math.max(1, counts.length)) * 10) / 10;
  return { days, people, avgInterviews: avg('interviews'), avgRetries: avg('retries') };
}

/** "면접 7일 전 지원자 40명은 모의면접을 평균 3.5번 봤어요. 나는 5일 남기고 2번이에요" */
export function paceCurveLine(c: PaceCurve | null): { text: string; behind: boolean } | null {
  if (!c) return null;
  const i = paceBucket(c.mine.days);
  const p = c.points.find((x) => x.days === PACE_CURVE_DAYS[i]);
  if (!p) return null;
  const left = c.mine.days === 0 ? '면접 당일에' : `${c.mine.days}일 남기고`;
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  return {
    text: `면접까지 ${p.days}일 안쪽으로 남은 지원자 ${p.people}명은 모의면접을 평균 ${fmt(p.avgInterviews)}번 봤어요. 나는 ${left} ${c.mine.interviews}번이에요`,
    behind: c.mine.interviews < p.avgInterviews,
  };
}

// ───────── 같은 회사 지원자 사이 ─────────

export interface CompanyStanding {
  /** 이 회사를 준비한 서로 다른 사람 수 (나 포함) */
  people: number;
  /** 상위 몇 % (5 단위, 50% 밖이어도 그대로) */
  top: number;
}

export function companyStandingLine(company: string, c: CompanyStanding | null | undefined): string | null {
  if (!c) return null;
  return `${josa(company.trim() || '이 회사', '을', '를')} 준비한 ${c.people}명 중 상위 ${tierOf(c.top)}%예요`;
}

// ───────── 붙은 사람들 사이 ─────────

/** 붙은 사람 중 나보다 준비를 덜 한 사람 수 */
export function passedBehindMe(mine: PrepCounts, passed: PrepCounts[]): number {
  const me = prepScore(mine);
  return passed.filter((p) => prepScore(p) < me).length;
}

/** "붙은 12명 중 4명보다 준비를 많이 했어요" */
export function passedRankLine(people: number, behind: number | undefined | null): string | null {
  if (typeof behind !== 'number' || people <= 0) return null;
  if (behind === 0) return `붙은 ${people}명 모두 지금의 나보다 준비를 많이 했어요`;
  if (behind >= people) return `붙은 ${people}명 모두보다 지금 내가 준비를 많이 했어요`;
  return `붙은 ${people}명 중 ${behind}명보다 지금 내가 준비를 많이 했어요`;
}
