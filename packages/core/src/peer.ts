import type { Goal, GapItem, InterviewRound, Quest } from './journey.ts';
import type { Experience, InterviewSession } from './types.ts';

/**
 * 다른 지원자의 데이터로 나를 더 정확히 코칭하기 (동의한 사람의 것만, 익명으로 모은 값).
 * - 익명 기출: 같은 회사, 같은 전형을 본 사람 5명 이상일 때 "N명 중 M명이 받은 질문"
 * - 준비한 양: 같은 회사와 직무를 준비한 사람 20명 이상일 때 준비한 양의 순위
 * - 서류가 요건을 채운 정도: 같은 묶음 20명 이상일 때 순위, 그 아래면 내 채점표와 지난번보다 오른 점수만
 * 실력이나 합격 가능성은 견주지 않는다. 측정되는 것(행동 횟수, 요건을 서류가 채운 정도)만 견주고,
 * 순위는 늘 다음에 채울 것 하나와 함께 보여 준다.
 * 서버(apps/server/src/peerQuestions.ts)와 웹이 같은 상수와 점수 계산을 쓴다.
 */

/** 익명 기출을 보여 주는 최소 인원 (같은 회사, 같은 전형을 본 서로 다른 사람) */
export const PEER_MIN_PEOPLE = 5;
/** 질문 하나를 보여 주려면 이만큼의 사람이 받았어야 한다 (한 사람만 받은 질문은 그 사람을 드러낼 수 있다) */
export const PEER_MIN_PER_QUESTION = 2;
/** 준비한 양 순위를 보여 주는 최소 인원 (같은 회사와 직무를 준비한 서로 다른 사람) */
export const PREP_MIN_PEOPLE = 20;
/** 이보다 아래(상위 N%의 N이 이보다 큼)면 숫자 대신 다음 행동 하나를 권한다 */
export const PREP_SHOW_TOP_UNTIL = 50;

/** 익명 기출을 모으는 전형 (서류는 받은 질문이 없다) */
export const PEER_ROUNDS = ['인적성', '1차 면접', '2차 면접', '임원 면접'] as const satisfies readonly InterviewRound[];
export type PeerRound = (typeof PEER_ROUNDS)[number];
export const isPeerRound = (r: string): r is PeerRound => (PEER_ROUNDS as readonly string[]).includes(r);

export interface PeerQuestion {
  text: string;
  /** 이 질문을 받은 서로 다른 사람 수 */
  count: number;
}
export interface PeerRoundStat {
  round: PeerRound;
  /** 이 전형을 본 서로 다른 사람 수 */
  people: number;
  questions: PeerQuestion[];
}

/** "이 회사 1차 면접을 본 7명 중 5명이 받은 질문이에요" */
export function peerQuestionNote(round: PeerRound, people: number, count: number): string {
  return `이 회사 ${round}을 본 ${people}명 중 ${count}명이 받은 질문이에요`;
}

// ───────── 준비한 양 ─────────

/** 준비한 양: 앱이 이미 재는 행동의 횟수만. 글이나 점수는 보내지 않는다 */
export interface PrepCounts {
  /** 이 목표로 끝낸 모의면접 수 */
  interviews: number;
  /** 모의면접에서 같은 질문에 다시 답한 수 */
  retries: number;
  /** 끝낸 필수 과제 수 */
  quests: number;
  /** 이 회사 서류를 마쳤는지 (지원했거나, 공고에 맞춰 고친 자소서나 양식 답이 있음) */
  doc: boolean;
}

/** 한 사람이 점수를 끝없이 올리지 못하게 항목마다 상한을 둔다 */
export const PREP_CAPS = { interviews: 30, retries: 100, quests: 20 } as const;
const PREP_WEIGHT = { interviews: 3, retries: 1, quests: 2, doc: 5 } as const;

export function clampPrep(c: PrepCounts): PrepCounts {
  const n = (v: number, max: number) => Math.max(0, Math.min(max, Math.floor(Number.isFinite(v) ? v : 0)));
  return { interviews: n(c.interviews, PREP_CAPS.interviews), retries: n(c.retries, PREP_CAPS.retries), quests: n(c.quests, PREP_CAPS.quests), doc: !!c.doc };
}

/** 준비 점수. 모의면접 3, 다시 답하기 1, 필수 과제 2, 서류 완성 5 */
export function prepScore(raw: PrepCounts): number {
  const c = clampPrep(raw);
  return c.interviews * PREP_WEIGHT.interviews + c.retries * PREP_WEIGHT.retries + c.quests * PREP_WEIGHT.quests + (c.doc ? PREP_WEIGHT.doc : 0);
}

/** 이 목표에 쌓인 준비한 양 */
export function prepCounts(goal: Goal, sessions: InterviewSession[], quests: Quest[]): PrepCounts {
  const mine = sessions.filter((s) => s.goalId === goal.id && s.kind !== 'drill');
  const done = mine.filter((s) => s.status === 'completed');
  const retries = mine.reduce((n, s) => n + Math.max(0, s.answers.length - new Set(s.answers.map((a) => a.questionId)).size), 0);
  return clampPrep({
    interviews: done.length,
    retries,
    quests: quests.filter((q) => q.goalId === goal.id && q.tier === 'required' && q.status === 'done').length,
    doc: goal.application?.status === 'applied' || !!goal.tailored?.length || !!goal.formRewrite,
  });
}

export type PrepNudge = 'retries' | 'interviews' | 'quests' | 'doc';

export interface PrepRank {
  /** 같은 묶음을 준비한 서로 다른 사람 수 */
  people: number;
  /** 상위 몇 %인지 (5 단위로 올림). 50% 밖이면 null */
  top: number | null;
  /** 다음 행동 하나. 50% 밖이면 숫자 대신 이것만 보여 준다 */
  nudge: PrepNudge | null;
}

/**
 * 순위 계산. 나보다 점수가 높은 사람 수로 상위 몇 %를 정한다.
 * 50% 밖이면 숫자 대신, 나보다 많이 한 사람들과 가장 크게 차이 나는 행동 하나를 고른다.
 */
/** 상위 몇 %인지. 나보다 높은 사람 수로 정하고 5 단위로 올린다 (같은 점수는 같은 자리) */
export function topPercent(mine: number, others: number[]): number {
  const above = others.filter((o) => o > mine).length;
  return Math.min(100, Math.max(5, Math.ceil((((above + 1) / (others.length + 1)) * 100) / 5) * 5));
}

/** 보여 줄 상위 %: 5, 10, 20, 30, 50으로 둥글게 올린다 (상위 17%는 상위 20%). 50% 밖이면 null (숫자를 보여 주지 않는다) */
export function friendlyTop(top: number | null | undefined): number | null {
  if (typeof top !== 'number' || !Number.isFinite(top)) return null;
  return [5, 10, 20, 30, 50].find((s) => top <= s) ?? null;
}

export function rankPrep(mine: PrepCounts, others: PrepCounts[]): Omit<PrepRank, 'people'> {
  const me = prepScore(mine);
  const above = others.filter((o) => prepScore(o) > me);
  const top = topPercent(me, others.map(prepScore));
  const c = clampPrep(mine);
  const avg = (k: 'interviews' | 'retries' | 'quests') => above.reduce((n, o) => n + clampPrep(o)[k], 0) / Math.max(1, above.length);
  const gaps: [PrepNudge, number][] = [
    ['retries', (avg('retries') - c.retries) * PREP_WEIGHT.retries],
    ['interviews', (avg('interviews') - c.interviews) * PREP_WEIGHT.interviews],
    ['quests', (avg('quests') - c.quests) * PREP_WEIGHT.quests],
    ['doc', c.doc ? 0 : (above.filter((o) => o.doc).length / Math.max(1, above.length)) * PREP_WEIGHT.doc],
  ];
  const best = gaps.sort((a, b) => b[1] - a[1])[0];
  // 순위는 늘 다음 행동 하나와 함께. 맨 위라 더 한 사람이 없으면 다시 답하기를 권한다
  const nudge: PrepNudge = best[1] > 0 ? best[0] : 'retries';
  return top <= PREP_SHOW_TOP_UNTIL ? { top, nudge } : { top: null, nudge };
}

export const PREP_NUDGE_LINE: Record<PrepNudge, string> = {
  retries: '이 공고를 준비한 다른 사람들은 약한 질문에 다시 답하기를 더 했어요. 하나만 해 볼까요?',
  interviews: '이 공고를 준비한 다른 사람들은 모의면접을 더 봤어요. 한 번만 해 볼까요?',
  quests: '이 공고를 준비한 다른 사람들은 필수 과제를 더 끝냈어요. 하나만 해 볼까요?',
  doc: '이 공고를 준비한 다른 사람들은 서류를 먼저 마쳤어요. 서류부터 마쳐 볼까요?',
};

/** 순위 한 줄. 보여 줄 게 없으면 null */
export function prepRankLine(r: PrepRank | null): string | null {
  if (!r || r.people < PREP_MIN_PEOPLE) return null;
  if (r.top !== null) return `이 공고를 준비한 사람 중 준비를 많이 한 편이에요. 상위 ${r.top}%`;
  return r.nudge ? PREP_NUDGE_LINE[r.nudge] : null;
}

// ───────── 서류가 공고 요건을 채운 정도 ─────────

/**
 * 채점표의 한 줄. 요건마다 "나와 비교하기"(roadmap)가 정한 연결을 그대로 쓴다.
 * AI 판단은 나와 비교하기 결과가 목표에 저장된 것이라, 같은 결과와 같은 경험 카드면 늘 같은 점수가 나온다.
 */
export interface DocFitRow {
  target: string;
  tier: GapItem['tier'];
  /** filled: 경험 카드가 이어져 있음, weak: 이어졌지만 약함, empty: 비었음 */
  state: 'filled' | 'weak' | 'empty';
}
export interface DocFit {
  /** 0~100 */
  score: number;
  rows: DocFitRow[];
  /** 요건에 이어진 경험 카드 중 성과에 숫자가 있는 카드 수 */
  numbered: { with: number; total: number };
  doc: boolean;
  /** 같은 입력인지 가리는 값 (요건 연결, 카드 성과, 서류 완성). 지난번과 견줄 때 쓴다 */
  basis: string;
}

/** 배점: 필수 요건 60, 우대 요건 20, 성과 숫자 10, 이 회사 서류 완성 10. 한쪽이 없으면 나머지로 나눠 갖는다 */
const DOC_FIT_POINTS = { required: 60, recommended: 20, numbers: 10, doc: 10 } as const;

const hashText = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};

/** 서류가 이 공고 요건을 얼마나 채웠는지 점수. 나와 비교하기 전이면 null */
export function docFitScore(goal: Goal, cards: Pick<Experience, 'id' | 'result'>[]): DocFit | null {
  const gaps = (goal.roadmap?.gaps ?? []).filter((g) => g.kind === 'requirement' || g.tier === 'required');
  if (!gaps.length) return null;
  const has = new Map(cards.map((c) => [c.id, c]));
  const rows: DocFitRow[] = gaps.map((g) => {
    const linked = g.cardIds.some((id) => has.has(id));
    const state: DocFitRow['state'] = g.coverage === 'covered' && linked ? 'filled' : g.coverage !== 'none' && linked ? 'weak' : 'empty';
    return { target: g.target, tier: g.tier, state };
  });
  const part = (tier: GapItem['tier']) => {
    const xs = rows.filter((r) => r.tier === tier);
    return xs.length ? xs.reduce((n, r) => n + (r.state === 'filled' ? 1 : r.state === 'weak' ? 0.5 : 0), 0) / xs.length : null;
  };
  const linkedIds = [...new Set(gaps.flatMap((g) => g.cardIds).filter((id) => has.has(id)))];
  const numbered = { with: linkedIds.filter((id) => /\d/.test(has.get(id)!.result ?? '')).length, total: linkedIds.length };
  const doc = goal.application?.status === 'applied' || !!goal.tailored?.length || !!goal.formRewrite;
  const parts: [number | null, number][] = [
    [part('required'), DOC_FIT_POINTS.required],
    [part('recommended'), DOC_FIT_POINTS.recommended],
    [numbered.total ? numbered.with / numbered.total : 0, DOC_FIT_POINTS.numbers],
    [doc ? 1 : 0, DOC_FIT_POINTS.doc],
  ];
  const max = parts.reduce((n, [v, w]) => n + (v === null ? 0 : w), 0);
  const got = parts.reduce((n, [v, w]) => n + (v === null ? 0 : v * w), 0);
  const score = max ? Math.round((got / max) * 100) : 0;
  const basis = hashText(JSON.stringify([rows, numbered, doc]));
  return { score, rows, numbered, doc, basis };
}

export interface DocFitRank {
  people: number;
  /** 상위 몇 %인지. 50% 밖이면 null (숫자 대신 빈 요건 하나를 권한다) */
  top: number | null;
}

export function rankDocFit(mine: number, others: number[]): Omit<DocFitRank, 'people'> {
  const top = topPercent(mine, others);
  return { top: top <= PREP_SHOW_TOP_UNTIL ? top : null };
}

/** 순위 한 줄. 보여 줄 게 없으면 null */
export function docFitRankLine(r: DocFitRank | null): string | null {
  if (!r || r.people < PREP_MIN_PEOPLE || r.top === null) return null;
  return `이 공고를 준비한 사람 중 서류가 요건을 많이 채운 편이에요. 상위 ${r.top}%`;
}

/** 다음에 채울 요건 하나: 비어 있는 필수 요건, 없으면 약한 필수, 없으면 빈 우대 요건 */
export function nextDocFitRow(fit: DocFit): DocFitRow | null {
  const order: [DocFitRow['tier'], DocFitRow['state']][] = [
    ['required', 'empty'],
    ['required', 'weak'],
    ['recommended', 'empty'],
    ['recommended', 'weak'],
  ];
  for (const [tier, state] of order) {
    const r = fit.rows.find((x) => x.tier === tier && x.state === state);
    if (r) return r;
  }
  return null;
}
