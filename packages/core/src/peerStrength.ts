import { familiesOf } from './onboarding.ts';
import { friendlyTop, PREP_MIN_PEOPLE, topPercent } from './peer.ts';
import type { Experience, InterviewSession } from './types.ts';

/**
 * 다른 지원자와 견준 내 강점 (나누기를 켠 사람끼리, 익명 숫자로만).
 * 연습 답변 채점표 다섯 항목, 말하기 지표 세 가지, 경험 카드 두 가지를 기기에서 숫자로 줄여 보낸다.
 * 답변 글, 녹음, 카드 내용은 보내지 않는다. 숫자는 반올림해 보내서 기기를 알아보기 어렵게 한다.
 * 같은 직군을 고른 사람이 PREP_MIN_PEOPLE명 넘으면 직군 안에서, 모자라면 나누기를 켠 지원자 전체와 견준다.
 * 항목마다 그 값을 가진 사람이 PREP_MIN_PEOPLE명 넘을 때만 순위를 낸다.
 * 합격 가능성은 말하지 않는다. 답하는 습관과 준비해 둔 것만 견주고, 보강할 점은 늘 바로 해 볼 일 하나와 함께 보여 준다.
 * 서버(apps/server/src/peerQuestions.ts)와 웹이 같은 항목과 계산을 쓴다.
 */

export const STRENGTH_KEYS = ['answered', 'myPart', 'result', 'reasoning', 'order', 'timeOk', 'fillers', 'startFast', 'cardNumbers', 'cards'] as const;
export type StrengthKey = (typeof STRENGTH_KEYS)[number];
export type StrengthValues = Partial<Record<StrengthKey, number>>;

/** 낮을수록 좋은 항목 */
const LOWER_BETTER: ReadonlySet<StrengthKey> = new Set<StrengthKey>(['fillers', 'startFast']);
/** 항목마다 받을 수 있는 값의 범위와 반올림 단위 */
export const STRENGTH_RANGE: Record<StrengthKey, { min: number; max: number; step: number }> = {
  answered: { min: 0, max: 3, step: 0.1 },
  myPart: { min: 0, max: 3, step: 0.1 },
  result: { min: 0, max: 3, step: 0.1 },
  reasoning: { min: 0, max: 3, step: 0.1 },
  order: { min: 0, max: 3, step: 0.1 },
  timeOk: { min: 0, max: 1, step: 0.05 },
  fillers: { min: 0, max: 30, step: 0.5 },
  startFast: { min: 0, max: 30, step: 0.5 },
  cardNumbers: { min: 0, max: 1, step: 0.05 },
  cards: { min: 0, max: 30, step: 1 },
};
/** 이만큼 쌓여야 그 항목을 보낸다 (답 몇 개, 카드 몇 장) */
export const STRENGTH_MIN_SAMPLES = 3;
/** 최근 답 몇 개로 재는지 */
const RECENT = 20;
/** 이보다 위(상위 N%의 N이 이보다 작거나 같음)면 강점으로 짚는다 */
export const STRENGTH_TOP_AT = 30;
/** 이보다 아래면 보강할 점으로 짚는다 */
export const STRENGTH_WEAK_AT = 60;

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/** 범위 안으로 자르고 반올림한다. 숫자가 아니면 undefined */
export function clampStrength(key: StrengthKey, v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  const r = STRENGTH_RANGE[key];
  return Number(roundTo(Math.max(r.min, Math.min(r.max, v)), r.step).toFixed(2));
}

export function clampStrengths(v: StrengthValues): StrengthValues {
  const out: StrengthValues = {};
  for (const k of STRENGTH_KEYS) {
    const x = clampStrength(k, v[k]);
    if (x !== undefined) out[k] = x;
  }
  return out;
}

/** 화면에 내 기록을 짚어 보여 줄 때 쓰는 셈 (기기에만 둔다) */
export interface StrengthBasis {
  /** 채점표가 있는 최근 답 수 */
  rubricAnswers: number;
  /** 말로 해서 잰 최근 답 수와 그중 시간 안이었던 답 수 */
  spoken: number;
  inTime: number;
  /** 말버릇을 센 답 수 */
  wordAnswers: number;
  cards: number;
  numbered: number;
}

export interface StrengthProfile {
  values: StrengthValues;
  basis: StrengthBasis;
}

/** 내 연습 기록과 경험 카드에서 견줄 숫자를 뽑는다 */
export function strengthProfile(sessions: InterviewSession[], cards: Pick<Experience, 'result'>[]): StrengthProfile {
  const answers = sessions
    .flatMap((s) => s.answers)
    .filter((a) => a.transcript.trim() && !a.feedbackDisputed)
    .sort((a, b) => Date.parse(b.answeredAt ?? '') - Date.parse(a.answeredAt ?? '') || 0);
  const values: StrengthValues = {};
  const avg = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;

  const rubrics = answers.flatMap((a) => (a.feedback?.contentRubric ? [a.feedback.contentRubric] : [])).slice(0, RECENT);
  if (rubrics.length >= STRENGTH_MIN_SAMPLES)
    for (const k of ['answered', 'myPart', 'result', 'reasoning', 'order'] as const) values[k] = avg(rubrics.map((r) => Math.max(0, Math.min(3, r[k] ?? 0))));

  const spoken = answers.filter((a) => !a.typed && a.metrics?.measured !== false && a.metrics?.durationSec > 0).slice(0, RECENT);
  const inTime = spoken.filter((a) => a.metrics.timeStatus === 'ok').length;
  if (spoken.length >= STRENGTH_MIN_SAMPLES) {
    values.timeOk = inTime / spoken.length;
    values.startFast = avg(spoken.map((a) => Math.max(0, a.metrics.startLatencySec || 0)));
  }
  const worded = spoken.filter((a) => a.metrics.wordsMeasured);
  if (worded.length >= STRENGTH_MIN_SAMPLES) values.fillers = avg(worded.map((a) => Math.max(0, a.metrics.fillerPerMin || 0)));

  const numbered = cards.filter((c) => /\d/.test(c.result ?? '')).length;
  if (cards.length >= STRENGTH_MIN_SAMPLES) {
    values.cardNumbers = numbered / cards.length;
    values.cards = cards.length;
  }
  return {
    values: clampStrengths(values),
    basis: { rubricAnswers: rubrics.length, spoken: spoken.length, inTime, wordAnswers: worded.length, cards: cards.length, numbered },
  };
}

/** 견줄 직군. 고른 희망 직무의 첫 직군, 없으면 null (지원자 전체와만 견준다) */
export function strengthFamily(desiredRoles: string[]): string | null {
  return familiesOf(desiredRoles)[0]?.id ?? null;
}

export interface StrengthRank {
  /** 상위 몇 % (5 단위) */
  top: number;
  /** 이 항목을 견준 서로 다른 사람 수 (나 빼고) */
  people: number;
  /** 다른 사람들의 평균 (반올림) */
  avg: number;
  /** 다른 사람 중 상위 10%의 평균 (옛 서버는 빠뜨린다) */
  top10?: number;
  /** 한 칸 위 칸과 그 칸에 들려면 필요한 값 (옛 서버는 빠뜨린다) */
  next?: { top: number; need: number } | null;
}
export interface StrengthResult {
  /** family: 같은 직군끼리, all: 나누기를 켠 지원자 전체 */
  scope: 'family' | 'all';
  ranks: Partial<Record<StrengthKey, StrengthRank>>;
  /** 항목을 묶은 종합 자리 (내 항목이 3개 넘고 사람이 넉넉할 때만, 옛 서버는 빠뜨린다) */
  overall?: { top: number; people: number } | null;
  /** 나와 자리가 비슷한 지원자 몇 명의 평균 (packages/core/src/peerVersus.ts, 옛 서버는 빠뜨린다) */
  rival?: import('./peerVersus.ts').RivalGroup | null;
}

/** 항목 하나의 순위. 낮을수록 좋은 항목은 뒤집어 센다 */
export function rankStrength(key: StrengthKey, mine: number, others: number[]): { top: number; avg: number } {
  const flip = LOWER_BETTER.has(key) ? -1 : 1;
  const top = topPercent(mine * flip, others.map((o) => o * flip));
  const avg = clampStrength(key, others.reduce((n, o) => n + o, 0) / Math.max(1, others.length)) ?? 0;
  return { top, avg };
}

export const STRENGTH_MIN_PEOPLE = PREP_MIN_PEOPLE;

// ───────── 화면 문구 ─────────

export interface StrengthCopy {
  label: string;
  /** 내 값을 보여 주는 말 */
  mine: (v: number, b: StrengthBasis) => string;
  /** 다른 사람 평균과 견주는 말 */
  compare: (mine: number, avg: number) => string;
  /** 보강할 때 바로 해 볼 일 */
  action: string;
  href: string;
}

const outOf3 = (v: number) => `${v.toFixed(1)}점`;
const rubricCompare = (mine: number, avg: number) => `나 ${outOf3(mine)}, 다른 지원자 평균 ${outOf3(avg)} (3점 만점)`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

export const STRENGTH_COPY: Record<StrengthKey, StrengthCopy> = {
  answered: {
    label: '묻는 말에 바로 답하기',
    mine: (_, b) => `최근 답 ${b.rubricAnswers}개에서 질문이 물은 것에 바로 답했어요`,
    compare: rubricCompare,
    action: '첫 문장에 질문이 물은 답을 먼저 말해 보는 연습을 해 봐요',
    href: '#/practice',
  },
  myPart: {
    label: '내가 한 일 분명히 말하기',
    mine: (_, b) => `최근 답 ${b.rubricAnswers}개에서 내가 맡은 몫이 잘 드러났어요`,
    compare: rubricCompare,
    action: '"우리 팀이" 대신 "제가"로 시작하는 문장을 넣어 다시 답해 봐요',
    href: '#/practice',
  },
  result: {
    label: '결과를 숫자나 장면으로 말하기',
    mine: (_, b) => `최근 답 ${b.rubricAnswers}개에서 무엇이 달라졌는지 분명히 말했어요`,
    compare: rubricCompare,
    action: '답 끝에 무엇이 얼마나 달라졌는지 한 문장을 붙여 다시 답해 봐요',
    href: '#/practice',
  },
  reasoning: {
    label: '왜 그렇게 했는지 말하기',
    mine: (_, b) => `최근 답 ${b.rubricAnswers}개에서 판단한 이유가 잘 보였어요`,
    compare: rubricCompare,
    action: '무엇을 보고 그렇게 정했는지 한 문장을 넣어 다시 답해 봐요',
    href: '#/practice',
  },
  order: {
    label: '결론부터 말하기',
    mine: (_, b) => `최근 답 ${b.rubricAnswers}개가 결론부터 시작해서 따라가기 쉬웠어요`,
    compare: rubricCompare,
    action: '첫 문장에 결론을 두고 이유를 뒤에 붙여 다시 답해 봐요',
    href: '#/practice',
  },
  timeOk: {
    label: '시간 안에 답하기',
    mine: (_, b) => `말로 한 답 ${b.spoken}개 중 ${b.inTime}개가 권장 시간 안이었어요`,
    compare: (mine, avg) => `나 ${pct(mine)}, 다른 지원자 평균 ${pct(avg)}`,
    action: '1분 안에 끝내는 짧은 답 연습을 해 봐요',
    href: '#/practice',
  },
  fillers: {
    label: '말버릇 적게 쓰기',
    mine: (v, b) => `말로 한 답 ${b.wordAnswers}개에서 1분에 ${v}번만 "음", "그" 같은 말을 썼어요`,
    compare: (mine, avg) => `나 1분에 ${mine}번, 다른 지원자 평균 ${avg}번`,
    action: '내가 자주 쓰는 말버릇을 확인하고 하나만 줄여 봐요',
    href: '#/me/habits',
  },
  startFast: {
    label: '머뭇거리지 않고 말 시작하기',
    mine: (v, b) => `말로 한 답 ${b.spoken}개를 평균 ${v}초 만에 시작했어요`,
    compare: (mine, avg) => `나 ${mine}초, 다른 지원자 평균 ${avg}초`,
    action: '모르는 질문에 3초 안에 첫마디를 떼는 연습을 해 봐요',
    href: '#/practice',
  },
  cardNumbers: {
    label: '경험에 성과 숫자 넣기',
    mine: (_, b) => `경험 카드 ${b.cards}장 중 ${b.numbered}장에 성과 숫자가 있어요`,
    compare: (mine, avg) => `나 ${pct(mine)}, 다른 지원자 평균 ${pct(avg)}`,
    action: '숫자가 없는 경험 카드 하나에 얼마나 달라졌는지 숫자를 넣어 봐요',
    href: '#/me/cards',
  },
  cards: {
    label: '꺼낼 경험 많이 모아 두기',
    mine: (_, b) => `면접에서 꺼낼 경험 카드를 ${b.cards}장 모았어요`,
    compare: (mine, avg) => `나 ${mine}장, 다른 지원자 평균 ${Math.round(avg)}장`,
    action: '예전 자소서로 경험 카드를 한 번에 더 만들어 봐요',
    href: '#/me/import',
  },
};

export interface StrengthPick {
  key: StrengthKey;
  rank: StrengthRank;
  mine: number;
}

/** 강점(상위 30% 안, 좋은 순 최대 2개)과 보강할 점(하위 40%에서 가장 처진 것 하나) */
export function pickStrengths(values: StrengthValues, ranks: StrengthResult['ranks']): { strengths: StrengthPick[]; weak: StrengthPick | null } {
  const all: StrengthPick[] = STRENGTH_KEYS.flatMap((key) => {
    const rank = ranks[key];
    const mine = values[key];
    return rank && mine !== undefined ? [{ key, rank, mine }] : [];
  });
  const strengths = all
    .filter((p) => p.rank.top <= STRENGTH_TOP_AT)
    .sort((a, b) => a.rank.top - b.rank.top)
    .slice(0, 2);
  const weak = all.filter((p) => p.rank.top >= STRENGTH_WEAK_AT && !strengths.includes(p)).sort((a, b) => b.rank.top - a.rank.top)[0] ?? null;
  return { strengths, weak };
}

/** "같은 직군 지원자 23명 중 상위 10%" */
export function strengthRankLine(scope: StrengthResult['scope'], familyLabel: string | null, r: StrengthRank): string {
  const who = scope === 'family' && familyLabel ? `${familyLabel} 지원자` : '다른 지원자';
  return `${who} ${r.people + 1}명 중 상위 ${friendlyTop(r.top) ?? r.top}%`;
}
