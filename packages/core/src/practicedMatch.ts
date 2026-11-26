import type { AnswerRecord, InterviewSession } from './types.ts';
import type { InterviewQuestion } from './schemas.ts';
import type { Debrief, Goal, Quest } from './journey.ts';
import { deliveryCounts, fillersCount } from './speech.ts';
import { localDay } from './date.ts';

/**
 * 면접 뒤: 실제로 받은 질문을 이 목표로 앱에서 연습한 질문과 견준다.
 * - 비슷한 질문 판단은 지금은 규칙(정규화와 낱말 겹침)으로 한다. AI 없이 돌고, 테스트로 고정한다.
 *   나중에 AI(Decision AI)로 바꿀 자리는 askedSimilarity 하나다. 받은 질문과 연습 질문 목록을 넘기고
 *   짝과 점수를 받는 모양으로 바꾸면 matchPracticed 아래는 그대로 쓴다.
 * - 떨어진 뒤 남은 것(받은 질문, 막힌 답, 끝낸 과제, 좋아진 말하기 지표)은 앱 기록에서 센 숫자만 쓴다.
 */

// ───────── 질문 정규화 ─────────

/** 질문마다 붙는 말이라 겹쳐도 비슷하다고 볼 수 없는 낱말 */
const STOP = new Set([
  '우리', '저희', '본인', '자신', '지원자', '당신', '어떤', '어떻게', '어느', '무엇', '무엇을', '뭐', '뭔가', '무슨', '그', '이', '저', '그것', '이것', '것', '거', '수', '좀',
  '혹시', '가장', '제일', '한번', '말씀', '말해', '말씀해', '얘기', '이야기', '설명', '소개해', '해', '해주세요', '주세요', '주시겠어요', '주실', '부탁', '부탁드립니다', '부탁드려요',
  '대해', '대해서', '관해', '관해서', '있나요', '있으신가요', '있습니까', '있으세요', '있다면', '없나요', '했나요', '하나요', '합니까', '하시나요', '생각', '생각하나요', '생각하시나요',
  '생각하세요', '생각해', '간단히', '짧게', '자세히', '구체적으로', '예를', '들어', '경우', '때', '적', '점', '등', '및', '또', '그리고', '그럼', '그러면', '네', '좋습니다',
]);

/** 뜻이 같은 말을 한 낱말로 모은다. "왜"와 "이유"처럼 묻는 방식만 다른 말 */
const SAME: Record<string, string> = {
  왜: '이유',
  까닭: '이유',
  동기: '이유',
  강점: '장점',
  약점: '단점',
  어려웠던: '어려움',
  힘들었던: '어려움',
  힘든: '어려움',
  어려운: '어려움',
  갈등: '갈등',
  충돌: '갈등',
  팀워크: '협업',
  협력: '협업',
  실패한: '실패',
  실수: '실패',
  회사: '회사',
  기업: '회사',
  자기소개: '자기소개',
  입사: '입사',
  들어와서: '입사',
  들어오면: '입사',
};

/** 낱말 끝에 붙는 조사와 말끝. 긴 것부터 떼고, 떼고 남은 말이 두 글자 이상일 때만 뗀다 */
const ENDINGS = [
  '하셨는지', '하셨나요', '하셨던', '이었나요', '였나요', '인가요', '입니까', '이라고', '에서는', '으로는', '에게서', '했던', '했나요', '했는지', '하나요', '하세요', '하는지',
  '했을', '하신', '해서', '하면', '하고', '하는', '되나요', '되는', '에서', '으로', '에게', '께서', '까지', '부터', '처럼', '보다', '이나', '라고', '인지', '이랑',
  '한', '했', '할', '된', '은', '는', '이', '가', '을', '를', '에', '로', '와', '과', '의', '도', '만', '랑', '요',
];

function stem(word: string): string {
  let w = word;
  // 두 번까지: "경험에서는" → "경험"
  for (let round = 0; round < 2; round++) {
    const end = ENDINGS.find((e) => w.endsWith(e) && w.length - e.length >= 2);
    if (!end) break;
    w = w.slice(0, -end.length);
  }
  return w;
}

/** 문장부호와 띄어쓰기를 정리한 질문 (같은 질문인지 바로 볼 때) */
export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 질문의 알맹이 낱말. 조사와 말끝을 떼고, 묻는 데 늘 붙는 말은 뺀다 */
export function questionTokens(text: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeQuestion(text).split(' ')) {
    if (!raw || STOP.has(raw)) continue;
    const s = stem(raw);
    if (!s || STOP.has(s)) continue;
    const t = SAME[s] ?? SAME[raw] ?? s;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** 두 낱말이 같은 말인지. 한쪽이 다른 쪽의 앞부분이면(두 글자 이상) 같은 말로 본다: "협업"과 "협업경험" */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 2 && long.startsWith(short);
}

function bigrams(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < s.length; i++) out.push(s.slice(i, i + 2));
  return out;
}

function dice<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): number {
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let hit = 0;
  for (const x of a) {
    const k = b.findIndex((y, i) => !used.has(i) && same(x, y));
    if (k >= 0) {
      used.add(k);
      hit++;
    }
  }
  return (2 * hit) / (a.length + b.length);
}

/**
 * 두 질문이 얼마나 비슷한지 0~1.
 * 알맹이 낱말 겹침(Dice)을 쓰고, 띄어쓰기가 달라 낱말이 갈린 경우("자기 소개")를 위해 글자 두 개씩 겹침도 조금 낮춰 본다.
 *
 * AI로 바꿀 자리: 여기서 규칙 대신 AI에게 "같은 걸 묻는 질문인가"를 물어 0~1로 받으면 된다.
 * 그때도 SIMILAR_AT 이상만 짝으로 보는 아래 흐름은 그대로 둔다.
 */
export function askedSimilarity(a: string, b: string): number {
  const na = normalizeQuestion(a).replace(/\s/g, '');
  const nb = normalizeQuestion(b).replace(/\s/g, '');
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = questionTokens(a);
  const tb = questionTokens(b);
  const byWord = dice(ta, tb, sameWord);
  const byChars = dice(bigrams(ta.join('')), bigrams(tb.join('')), (x, y) => x === y);
  return Math.round(Math.max(byWord, byChars * 0.85) * 100) / 100;
}

/** 이 점수 이상이면 미리 연습한 질문으로 본다 */
export const SIMILAR_AT = 0.5;

// ───────── 이 목표로 연습한 질문 ─────────

export type PracticeSource = 'mock' | 'daily' | 'rehearsal' | 'probe' | 'drill';

export const PRACTICE_SOURCE_LABEL: Record<PracticeSource, string> = {
  mock: '모의면접',
  daily: '3분 면접',
  rehearsal: '전날 30분 연습',
  probe: '찌를 곳 지도',
  drill: '연습 탭',
};

export interface PracticedQuestion {
  text: string;
  source: PracticeSource;
  sessionId: string;
  /** 처음 답한 날 YYYY-MM-DD */
  day: string;
  /** 처음 답한 내 답 (글로 쓰거나 받아 적은 말) */
  firstAnswer: string;
  /** 같은 결과 안에서 다시 답했으면 마지막으로 다시 한 답. 안 했으면 null */
  retryAnswer: string | null;
}

function sourceOf(s: InterviewSession, a: AnswerRecord): PracticeSource {
  if (a.questionId.startsWith('probe') || a.question.id.startsWith('probe')) return 'probe';
  if (s.rehearsal) return 'rehearsal';
  if (s.drill === 'daily') return 'daily';
  if (s.kind === 'drill' || s.drill) return 'drill';
  return 'mock';
}

/**
 * 이 목표로 답해 본 질문. 이 목표의 모의면접(전날 30분, 찌를 곳 지도 포함)과,
 * 목표 없이 한 연습 탭 기록(3분 면접 등)을 함께 본다. 다른 목표로 한 연습은 넣지 않는다.
 * until(YYYY-MM-DD)을 주면 그날까지 한 연습만 (면접 보러 가기 전에 한 것).
 */
export function practicedQuestions(goal: Pick<Goal, 'id'>, sessions: InterviewSession[], until?: string): PracticedQuestion[] {
  const out: PracticedQuestion[] = [];
  const mine = sessions
    .filter((s) => (s.goalId ? s.goalId === goal.id : s.kind === 'drill' || !!s.drill))
    .filter((s) => !until || localDay(s.createdAt) <= until)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const s of mine) {
    const byQuestion = new Map<string, AnswerRecord[]>();
    for (const a of s.answers) {
      if (!a.transcript.trim()) continue;
      byQuestion.set(a.questionId, [...(byQuestion.get(a.questionId) ?? []), a]);
    }
    for (const tries of byQuestion.values()) {
      const first = tries[0];
      out.push({
        text: first.question.text,
        source: sourceOf(s, first),
        sessionId: s.id,
        day: localDay(s.createdAt),
        firstAnswer: first.transcript.trim(),
        retryAnswer: tries.length > 1 ? tries[tries.length - 1].transcript.trim() : null,
      });
    }
  }
  return out;
}

// ───────── 짝짓기 ─────────

export interface ReceivedPair {
  /** 실제로 받은 질문 */
  received: string;
  felt: 'good' | 'meh';
  /** 이어진 연습 질문. 없으면 연습하지 않은 질문 */
  practiced: PracticedQuestion | null;
  score: number;
}

export interface PracticedMatch {
  pairs: ReceivedPair[];
  /** 받은 질문 수 */
  total: number;
  /** 미리 연습한 질문 수 */
  practicedCount: number;
}

/**
 * 받은 질문마다 가장 비슷한 연습 질문을 하나 짝짓는다.
 * 점수가 같으면 다시 답한 것, 그다음 가장 최근에 답한 것을 고른다(그때 내 답을 보여 주려고).
 * 연습 질문 하나가 여러 받은 질문과 이어질 수 있다 (면접관은 같은 걸 다르게 두 번 묻기도 한다).
 */
export function matchPracticed(received: { text: string; felt?: 'good' | 'meh' }[], practiced: PracticedQuestion[]): PracticedMatch {
  const pairs = received
    .filter((r) => r.text.trim())
    .map((r) => {
      let best: PracticedQuestion | null = null;
      let bestScore = 0;
      for (const p of practiced) {
        const score = askedSimilarity(r.text, p.text);
        if (score < SIMILAR_AT) continue;
        const better =
          score > bestScore ||
          (score === bestScore && best !== null && ((!!p.retryAnswer && !best.retryAnswer) || (!!p.retryAnswer === !!best.retryAnswer && p.day >= best.day)));
        if (better) {
          best = p;
          bestScore = score;
        }
      }
      return { received: r.text.trim(), felt: r.felt ?? 'good', practiced: best, score: bestScore };
    });
  return { pairs, total: pairs.length, practicedCount: pairs.filter((p) => p.practiced).length };
}

/** 복기 하나를 그 면접 날까지 한 연습과 견준다 */
export function debriefPracticedMatch(goal: Pick<Goal, 'id'>, debrief: Pick<Debrief, 'questions' | 'date'>, sessions: InterviewSession[]): PracticedMatch {
  return matchPracticed(debrief.questions, practicedQuestions(goal, sessions, debrief.date));
}

/** 받은 질문 수에 맞춘 한 줄. 연습한 게 없으면 다음으로 이어지는 말로 */
export function practicedLine(m: Pick<PracticedMatch, 'total' | 'practicedCount'>): string {
  if (!m.total) return '';
  if (m.practicedCount === m.total) return `받은 질문 ${m.total}개 모두 미리 연습했어요`;
  if (m.practicedCount === 0) return `받은 질문 ${m.total}개는 이번에 처음 받은 질문이에요`;
  return `받은 질문 ${m.total}개 중 ${m.practicedCount}개는 미리 연습했어요`;
}

// ───────── 다음 연습에 넣기 ─────────

/** 다음 연습에 넣어 둔 질문. 이 목표에서 연습 안 한 질문이나, 다른 목표에서 가져온 질문 */
export interface QueuedQuestion {
  text: string;
  /** 'unpracticed': 이 목표 면접에서 받았는데 연습 안 한 질문, 'carried': 다른 지원에서 가져온 질문 */
  from: 'unpracticed' | 'carried';
  /** 이 질문을 받은 목표의 회사 */
  company: string;
  fromGoalId: string;
  round: string;
  addedAt: string;
}

const squash = (t: string) => normalizeQuestion(t).replace(/\s/g, '');

/** 목록에 질문을 더한다. 이미 있는(비슷한 것 말고 같은) 질문은 다시 넣지 않는다 */
export function addQueued(list: QueuedQuestion[] | undefined, add: QueuedQuestion[]): QueuedQuestion[] {
  const out = [...(list ?? [])];
  for (const q of add) if (q.text.trim() && !out.some((x) => squash(x.text) === squash(q.text))) out.push(q);
  return out;
}

/** 이 목표의 다음 연습 질문으로 넣을, 연습 안 한 받은 질문 */
export function unpracticedToQueue(goal: Pick<Goal, 'id' | 'company'>, debrief: Pick<Debrief, 'round'>, match: PracticedMatch, at = new Date().toISOString()): QueuedQuestion[] {
  return match.pairs.filter((p) => !p.practiced).map((p) => ({ text: p.received, from: 'unpracticed' as const, company: goal.company, fromGoalId: goal.id, round: debrief.round, addedAt: at }));
}

/** 다른 목표로 가져갈 질문: 이 목표에서 받은 질문 모두, 아쉬웠던 것 먼저 */
export function questionsToCarry(goal: Pick<Goal, 'id' | 'company' | 'debriefs'>, at = new Date().toISOString()): QueuedQuestion[] {
  const all = (goal.debriefs ?? []).flatMap((d) => d.questions.map((q) => ({ q, round: d.round })));
  const ordered = [...all.filter((x) => x.q.felt === 'meh'), ...all.filter((x) => x.q.felt !== 'meh')];
  return addQueued([], ordered.map(({ q, round }) => ({ text: q.text, from: 'carried' as const, company: goal.company, fromGoalId: goal.id, round, addedAt: at })));
}

/** 다음 연습에 넣은 질문을 모의면접 질문으로. 이미 이 목표에서 답해 본 질문은 뺀다 */
export function queuedPracticeQuestions(goal: Pick<Goal, 'id' | 'queuedQuestions'>, sessions: InterviewSession[], max = 6): InterviewQuestion[] {
  const done = practicedQuestions(goal, sessions);
  return (goal.queuedQuestions ?? [])
    .filter((q) => !done.some((p) => squash(p.text) === squash(q.text)))
    .slice(0, max)
    .map((q, i) => ({
      id: `queued${i + 1}`,
      text: q.text,
      category: 'past' as const,
      intent: q.from === 'carried' ? `${q.company} ${q.round}에서 실제로 받은 질문에 미리 답해 보기` : `${q.round}에서 받았는데 연습 못 한 질문 답해 보기`,
      traitsProbed: [],
      timeLimitSec: 90,
      fromPastQuestion: true,
      basis: q.from === 'carried' ? `${q.company} 면접에서 실제로 받은 질문이에요` : '지난 면접에서 실제로 받은 질문이에요',
      askedBy: null,
    }));
}

// ───────── 떨어진 뒤 남은 것 ─────────

export interface SpeakingGain {
  /** 'fillers': 분당 말버릇이 줄었다, 'delivery': 전달력 점수가 올랐다 */
  key: 'fillers' | 'delivery';
  before: number;
  after: number;
}

export interface RejectLeftovers {
  /** 이 지원에서 받은 질문 (모든 전형) */
  received: number;
  /** 아쉬웠다고 표시한 질문 */
  stuck: number;
  /** 끝낸 준비 과제 */
  questsDone: number;
  /** 미리 연습한 받은 질문 */
  practiced: number;
  /** 첫 연습보다 좋아진 말하기 지표. 잴 수 없거나 나아지지 않았으면 null */
  speaking: SpeakingGain | null;
  /** 다시 답해 볼 막힌 질문 하나 (아쉬웠던 것 먼저, 그다음 연습 안 한 것) */
  retryOne: string | null;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const one = (n: number) => Math.round(n * 10) / 10;

/**
 * 이 목표의 첫 연습과 마지막 연습의 말하기를 견준다. 말버릇(분당)이 줄었으면 그것, 아니면 전달력 점수가 올랐는지.
 * 두 번 넘게 재지 못했거나 나아지지 않았으면 null (지어내지 않는다).
 */
export function speakingGain(goalId: string, sessions: InterviewSession[]): SpeakingGain | null {
  const measured = sessions
    .filter((s) => s.goalId === goalId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((s) => ({
      fillers: avg(s.answers.filter((a) => a.transcript.trim() && fillersCount(a)).map((a) => a.metrics.fillerPerMin)),
      delivery: avg(s.answers.filter((a) => a.transcript.trim() && deliveryCounts(a)).map((a) => a.metrics.deliveryScore)),
    }));
  const f = measured.filter((m) => m.fillers !== null).map((m) => m.fillers!);
  if (f.length >= 2 && one(f[f.length - 1]) < one(f[0])) return { key: 'fillers', before: one(f[0]), after: one(f[f.length - 1]) };
  const d = measured.filter((m) => m.delivery !== null).map((m) => m.delivery!);
  if (d.length >= 2 && Math.round(d[d.length - 1]) > Math.round(d[0])) return { key: 'delivery', before: Math.round(d[0]), after: Math.round(d[d.length - 1]) };
  return null;
}

export function speakingGainLine(g: SpeakingGain): string {
  return g.key === 'fillers' ? `말버릇 1분에 ${g.before}번에서 ${g.after}번으로` : `전달력 ${g.before}점에서 ${g.after}점으로`;
}

/** 떨어진 지원에서 남은 것을 앱 기록으로 센다 */
export function rejectLeftovers(goal: Goal, sessions: InterviewSession[], quests: Quest[]): RejectLeftovers {
  const debriefs = goal.debriefs ?? [];
  const received = debriefs.flatMap((d) => d.questions);
  const matches = debriefs.map((d) => debriefPracticedMatch(goal, d, sessions));
  const stuck = received.filter((q) => q.felt === 'meh');
  const unpracticed = matches.flatMap((m) => m.pairs.filter((p) => !p.practiced).map((p) => p.received));
  return {
    received: received.length,
    stuck: stuck.length,
    questsDone: quests.filter((q) => q.goalId === goal.id && q.status === 'done').length,
    practiced: matches.reduce((n, m) => n + m.practicedCount, 0),
    speaking: speakingGain(goal.id, sessions),
    retryOne: stuck[0]?.text ?? unpracticed[0] ?? null,
  };
}

/** 받은 질문을 가져갈 수 있는 다른 목표: 보관하지 않았고, 아직 떨어졌다고 적지 않은 목표 */
export function carryTargets(goals: Goal[], fromId: string): Goal[] {
  return goals.filter((g) => g.id !== fromId && !g.archivedAt && !(g.debriefs ?? []).some((d) => d.outcome === 'fail') && g.application?.result !== 'fail');
}
