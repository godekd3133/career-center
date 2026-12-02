import { clampPrep, friendlyTop, PREP_SHOW_TOP_UNTIL, prepScore, topPercent, type PeerRoundStat, type PrepCounts } from './peer.ts';
import type { RankChange } from './peerPosting.ts';
import { STRENGTH_COPY, STRENGTH_KEYS, type StrengthKey, type StrengthResult, type StrengthValues } from './peerStrength.ts';

/**
 * 다른 지원자 사이 내 자리 (자신감을 주려고 보여 주는 숫자).
 * - 상위 몇 %는 5, 10, 20, 30, 50으로 둥글게 올려 쓴다. 50% 밖이면 %를 쓰지 않고, 앞선 항목 하나나 오른 폭을 보여 준다
 * - 숫자는 부풀리지 않는다. 둥글게 올리기만 하고(상위 17%는 상위 20%), 늘 누구와 견줬는지 함께 쓴다
 * - 합격 가능성은 말하지 않는다
 * 서버(apps/server/src/peerQuestions.ts)와 웹이 같은 계산을 쓴다.
 */

// ───────── 강점 항목을 묶은 종합 자리 ─────────

/** 종합 자리를 내려면 내 값이 있는 항목이 이만큼 있어야 한다 */
export const STANDING_MIN_KEYS = 3;
const LOWER_BETTER: ReadonlySet<StrengthKey> = new Set<StrengthKey>(['fillers', 'startFast']);

/** 항목마다 다른 사람 값을 좋은 순으로 정렬해 둔다 (내 값보다 앞선 사람 비율을 빨리 세려고) */
export function strengthTables(rows: StrengthValues[]): Partial<Record<StrengthKey, number[]>> {
  const out: Partial<Record<StrengthKey, number[]>> = {};
  for (const k of STRENGTH_KEYS) {
    const flip = LOWER_BETTER.has(k) ? -1 : 1;
    const xs = rows.flatMap((r) => (typeof r[k] === 'number' ? [(r[k] as number) * flip] : []));
    if (xs.length) out[k] = xs.sort((a, b) => a - b);
  }
  return out;
}

/** 정렬된 표에서 v보다 큰 값 수 */
function countAbove(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return sorted.length - lo;
}

/** 한 사람의 종합 값: 항목마다 나보다 앞선 사람 비율의 평균 (작을수록 앞). 항목이 모자라면 null */
export function standingValue(values: StrengthValues, tables: Partial<Record<StrengthKey, number[]>>): number | null {
  const shares: number[] = [];
  for (const k of STRENGTH_KEYS) {
    const v = values[k];
    const t = tables[k];
    if (typeof v !== 'number' || !t?.length) continue;
    shares.push(countAbove(t, v * (LOWER_BETTER.has(k) ? -1 : 1)) / t.length);
  }
  return shares.length >= STANDING_MIN_KEYS ? shares.reduce((n, x) => n + x, 0) / shares.length : null;
}

/** 강점 항목을 묶은 종합 자리. 나를 뺀 사람들의 값으로 표를 만들고, 그 사람들끼리의 종합 값과 내 것을 견준다 */
export function rankStanding(mine: StrengthValues, others: StrengthValues[]): { top: number; people: number } | null {
  const tables = strengthTables(others);
  const me = standingValue(mine, tables);
  if (me === null) return null;
  const theirs = others.map((o) => standingValue(o, tables)).filter((x): x is number => x !== null);
  if (!theirs.length) return null;
  // 작을수록 앞이라 뒤집어 센다
  return { top: topPercent(-me, theirs.map((x) => -x)), people: theirs.length };
}

// ───────── 나 탭 머리 한 줄 ─────────

export type StandingHeadline =
  | { kind: 'overall'; top: number; who: string }
  | { kind: 'item'; key: StrengthKey; top: number; who: string }
  | { kind: 'risen'; key: StrengthKey; up: number; days: number };

/** 누구와 견줬는지 ("같은 직군 지원자", "나누기를 켠 지원자") */
export function standingWho(scope: StrengthResult['scope'], familyLabel: string | null): string {
  return scope === 'family' && familyLabel ? `${familyLabel} 지원자` : '나누기를 켠 지원자';
}

/**
 * 맨 위에 크게 보여 줄 한 가지. 종합 자리가 상위 50% 안이면 그것, 아니면 가장 앞선 항목(50% 안),
 * 그것도 없으면 가장 많이 오른 항목. 아무것도 없으면 null (숫자 없이 보강할 것만 보여 준다)
 */
export function standingHeadline(
  result: Pick<StrengthResult, 'scope' | 'ranks' | 'overall'>,
  values: StrengthValues,
  familyLabel: string | null,
  risen: { key: StrengthKey; change: RankChange }[] = [],
): StandingHeadline | null {
  const who = standingWho(result.scope, familyLabel);
  const overall = friendlyTop(result.overall?.top);
  if (overall !== null) return { kind: 'overall', top: overall, who };
  const best = STRENGTH_KEYS.flatMap((key) => {
    const top = result.ranks[key]?.top;
    return typeof top === 'number' && values[key] !== undefined ? [{ key, top }] : [];
  }).sort((a, b) => a.top - b.top)[0];
  const bestTop = friendlyTop(best?.top);
  if (best && bestTop !== null) return { kind: 'item', key: best.key, top: bestTop, who };
  const up = risen[0];
  if (up) return { kind: 'risen', key: up.key, up: up.change.up, days: up.change.days };
  return null;
}

/** 머리 한 줄의 작은 설명 */
export function standingHeadlineNote(h: StandingHeadline): string {
  if (h.kind === 'overall') return `답하는 습관과 모아 둔 경험을 묶어 ${h.who}와 견줬어요`;
  if (h.kind === 'item') return `${h.who}와 견줬을 때 가장 앞선 항목이에요`;
  return `${STRENGTH_COPY[h.key].label}가 ${h.days}일 전보다 ${h.up}% 앞으로 왔어요`;
}

// ───────── 면접을 마친 뒤 한 줄 ─────────

/** 면접 한 번에서 볼 수 없는 항목 (경험 카드는 면접 답이 아니다) */
const NOT_IN_INTERVIEW: ReadonlySet<StrengthKey> = new Set<StrengthKey>(['cards', 'cardNumbers']);

export interface InterviewPeerLine {
  key: StrengthKey;
  top: number;
  text: string;
  note: string;
}

/** 이번 면접 답만으로 잰 숫자를 다른 지원자와 견줘, 가장 앞선 항목 하나 (상위 30% 안일 때만). 없으면 null */
export function interviewPeerLine(values: StrengthValues, result: Pick<StrengthResult, 'scope' | 'ranks'> | null, familyLabel: string | null): InterviewPeerLine | null {
  if (!result) return null;
  const best = STRENGTH_KEYS.flatMap((key) => {
    const top = result.ranks[key]?.top;
    return !NOT_IN_INTERVIEW.has(key) && typeof top === 'number' && values[key] !== undefined && top <= 30 ? [{ key, top }] : [];
  }).sort((a, b) => a.top - b.top)[0];
  const top = friendlyTop(best?.top);
  if (!best || top === null) return null;
  const who = standingWho(result.scope, familyLabel);
  return {
    key: best.key,
    top,
    text: `이번 면접의 ${STRENGTH_COPY[best.key].label}는 ${who} 중 상위 ${top}%였어요`,
    note: '이번 면접 답만 따로 재서 다른 지원자의 평소 연습과 견줬어요',
  };
}

// ───────── 아직 못 받아 본 질문 ─────────

/**
 * 비슷한 질문을 한 묶음으로 보는 열쇠. 띄어쓰기, 문장부호, 흔한 말끝만 뗀다.
 * 서버가 나눈 질문을 묶을 때와 기기가 내가 받은 질문과 맞출 때 같은 것을 쓴다.
 */
export function peerQuestionKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/(말씀해\s*주시겠어요|말씀해주세요|해주시겠어요|해주실래요|해주세요|해보세요|하세요|인가요|일까요|입니까|습니까|합니까|나요|가요|까요|어요|에요|예요|이에요|죠|요)$/u, '');
}

export interface UnseenPeerQuestion {
  text: string;
  count: number;
  people: number;
  round: PeerRoundStat['round'];
}

/** 다른 사람이 많이 받은 질문 중 내가 모의면접에서 아직 못 받아 본 것 (많이 받은 순) */
export function unseenPeerQuestions(rounds: PeerRoundStat[], askedTexts: string[]): UnseenPeerQuestion[] {
  const asked = new Set(askedTexts.map(peerQuestionKey));
  return rounds
    .flatMap((r) => r.questions.filter((q) => !asked.has(peerQuestionKey(q.text))).map((q) => ({ text: q.text, count: q.count, people: r.people, round: r.round })))
    .sort((a, b) => b.count / b.people - a.count / a.people);
}

/** 내가 받아 봤는지 */
export function askedPeerQuestion(text: string, askedTexts: string[]): boolean {
  const k = peerQuestionKey(text);
  return askedTexts.some((t) => peerQuestionKey(t) === k);
}

/** "이 회사 1차 면접을 본 10명 중 7명이 받은 질문인데, 나는 아직 못 받아 봤어요" */
export function unseenQuestionLine(q: UnseenPeerQuestion): string {
  return `이 회사 ${q.round}을 본 ${q.people}명 중 ${q.count}명이 받은 질문인데, 나는 아직 모의면접에서 못 받아 봤어요`;
}

// ───────── 비슷한 날 면접 보는 사람과 준비 속도 ─────────

/** 면접 날이 이만큼(일) 안쪽으로 차이 나면 비슷한 날로 본다 */
export const PACE_DAY_WINDOW = 1;

export interface PrepPace {
  /** 비슷한 날 면접 보는 서로 다른 사람 수 (나 빼고) */
  people: number;
  /** 준비한 양 상위 몇 % (둥근 값). 50% 밖이면 null */
  top: number | null;
  /** 그 사람들이 지금까지 본 모의면접 수 평균 (반올림) */
  avgInterviews: number;
  /** 그 사람들이 같은 질문에 다시 답한 수 평균 (반올림, 옛 서버는 빠뜨린다) */
  avgRetries?: number;
}

export function rankPace(mine: PrepCounts, others: PrepCounts[]): Omit<PrepPace, 'people'> {
  const top = topPercent(prepScore(mine), others.map(prepScore));
  const avg = (k: 'interviews' | 'retries') => Math.round(others.reduce((n, o) => n + clampPrep(o)[k], 0) / Math.max(1, others.length));
  return { top: top <= PREP_SHOW_TOP_UNTIL ? friendlyTop(top) : null, avgInterviews: avg('interviews'), avgRetries: avg('retries') };
}

/** 두 날짜(YYYY-MM-DD) 사이 일 수 */
export function dayGap(a: string, b: string): number {
  return Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

export type PaceNudge = 'interviews' | 'retries';

/**
 * 준비 속도 한 줄. 앞서면 상위 %, 아니면 모의면접 수나 다시 답한 수 중 평균과 더 벌어진 것 하나를 견주고 한 번 더 권한다.
 * 둘 다 평균만큼 했으면 null
 */
export function paceLine(p: PrepPace | null, mine: PrepCounts): { text: string; nudge: PaceNudge | null } | null {
  if (!p) return null;
  const who = `나와 비슷한 날 면접 보는 지원자 ${p.people}명`;
  if (p.top !== null) return { text: `${who} 중 준비를 많이 한 편이에요. 상위 ${p.top}%`, nudge: null };
  const c = clampPrep(mine);
  // 모의면접 하나는 다시 답하기 세 번만큼 친다 (prepScore와 같은 무게)
  const gapInterviews = (p.avgInterviews - c.interviews) * 3;
  const gapRetries = (p.avgRetries ?? 0) - c.retries;
  if (gapInterviews <= 0 && gapRetries <= 0) return null;
  if (gapInterviews >= gapRetries)
    return { text: `${who}은 지금까지 모의면접을 평균 ${p.avgInterviews}번 봤어요. 나는 ${c.interviews}번이에요. 한 번만 더 해 볼까요?`, nudge: 'interviews' };
  return { text: `${who}은 약한 질문에 평균 ${p.avgRetries}번 다시 답했어요. 나는 ${c.retries}번이에요. 하나만 더 해 볼까요?`, nudge: 'retries' };
}
