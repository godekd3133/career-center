import type { AnswerRecord, InterviewSession, RehearsalStep } from './types.ts';
import type { InterviewQuestion } from './schemas.ts';
import { ANSWER_KIND, type Goal } from './journey.ts';
import { daysUntil } from './date.ts';
import { fillersCount } from './speech.ts';
import { withJosa } from './jobs.ts';
import { isCheckItem } from './evalCheck.ts';

/**
 * 면접 전날 30분 연습.
 * 회사와 나올 질문 훑기(3분) → 질문 5개 답하기(15분) → 결과 보기(5분) → 가장 아쉬운 질문 다시 답하기(7분) → 전후 비교.
 * 화면은 기존 모의면접, 보고서의 다시 답하기, 회사 알아보기 결과를 그대로 쓰고, 여기에는 순서와 고르는 일만 둔다.
 */

export const REHEARSAL_STEPS: { key: Exclude<RehearsalStep, 'done'>; label: string; minutes: number }[] = [
  { key: 'brief', label: '회사와 질문 훑기', minutes: 3 },
  { key: 'answer', label: '질문 5개 답하기', minutes: 15 },
  { key: 'result', label: '결과 보기', minutes: 5 },
  { key: 'retry', label: '한 번 더 답하기', minutes: 7 },
];

/** 이 연습에서 묻는 질문 수. 자기소개와 지원 동기에 이 회사 질문 셋 */
export const REHEARSAL_QUESTION_COUNT = 5;

/** 면접이 내일인 목표 하나. 당일에는 워밍업(ddayPlan)이 따로 있어서 30분 연습을 권하지 않는다 */
export function rehearsalGoal(goals: Goal[], today = new Date()): Goal | null {
  const soon = goals
    .filter((g) => !g.archivedAt && g.interviewDate)
    .map((g) => ({ g, d: daysUntil(g.interviewDate, today) }))
    .filter((x) => x.d === 1);
  return soon[0]?.g ?? null;
}

/** 이 목표로 하던 전날 연습. 사흘이 지난 것은 이어 하지 않는다 */
export function latestRehearsal(sessions: InterviewSession[], goalId: string, today = new Date()): InterviewSession | null {
  const limit = today.getTime() - 3 * 86400000;
  return (
    sessions
      .filter((s) => s.goalId === goalId && s.rehearsal && new Date(s.createdAt).getTime() >= limit)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
  );
}

const base = () => ({ traitsProbed: [] as string[], fromPastQuestion: false, basis: null, askedBy: null });
const squash = (t: string) => t.replace(/[\s.,!?~"'“”]/g, '');

/**
 * 연습 질문 다섯 개: 1분 자기소개와 지원 동기는 꼭 넣고, 나머지는 AI가 이 회사로 고른 질문에서 앞의 셋.
 * AI 질문 중 자기소개, 지원 동기와 겹치는 것은 뺀다
 */
export function rehearsalQuestions(fromAi: InterviewQuestion[]): InterviewQuestion[] {
  const fixed: InterviewQuestion[] = [
    { ...base(), id: 'r-intro', text: ANSWER_KIND.intro60.question, category: 'intro', intent: '1분 안에 나를 소개하기', timeLimitSec: 60 },
    { ...base(), id: 'r-motivation', text: ANSWER_KIND.motivation.question, category: 'motivation', intent: '이 회사여야 하는 이유를 결론부터', timeLimitSec: 90 },
  ];
  const seen = new Set(fixed.map((q) => squash(q.text)));
  const rest = fromAi
    .filter((q) => q.category !== 'intro' && q.category !== 'motivation' && !seen.has(squash(q.text)))
    .slice(0, REHEARSAL_QUESTION_COUNT - fixed.length)
    .map((q, i) => ({ ...q, id: `r${i + 1}`, timeLimitSec: Math.min(120, q.timeLimitSec || 90) }));
  return [...fixed, ...rest];
}

function firstAttempts(s: InterviewSession): AnswerRecord[] {
  return s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
}

/** 고칠 점 하나. 실제로 한 말(quote)과 무엇이 문제인지, 바꾼 문장 */
export interface TopFix {
  questionId: string;
  /** 몇 번째 질문인지 (1부터). 모르면 0 */
  n: number;
  quote: string;
  problem: string;
  rewrite: string;
  /** 같은 약점이 되풀이된 다른 답변 (몇 번째 질문, 그 답변 속 말). 예전 정리에는 없다 */
  repeats?: { n: number; quote: string }[];
  /** 면접관이 이 약점을 듣고 어떻게 읽는지 */
  why?: string;
}

/**
 * 보고서 맨 위에 둘 고칠 점 하나.
 * AI 정리가 고른 것(서버에서 인용을 실제 답변과 맞춰 둠)을 쓴다. 고칠 점이 없던 예전 정리면 null(예전 화면을 그대로 쓴다).
 * 정리를 아직 못 받았으면 가장 아쉬운 답변의 평가에서 첫 보강점, 없으면 표현 다듬기를 가져온다.
 */
export function topFixOf(session: InterviewSession): TopFix | null {
  const firsts = firstAttempts(session);
  const fix = session.summary?.topFix;
  if (fix?.problem?.trim()) {
    // 정리에 보낸 답변 순서는 session.answers 순서와 같다 (다시 답한 기록은 뒤에 붙는다)
    const a = fix.answerNumber >= 1 ? session.answers[fix.answerNumber - 1] : undefined;
    const n = a ? firsts.findIndex((x) => x.questionId === a.questionId) + 1 : 0;
    const numberOf = (answerNumber: number) => {
      const x = answerNumber >= 1 ? session.answers[answerNumber - 1] : undefined;
      return x ? firsts.findIndex((f) => f.questionId === x.questionId) + 1 : 0;
    };
    const repeats = (fix.repeats ?? []).map((r) => ({ n: numberOf(r.answerNumber), quote: r.quote })).filter((r) => r.n > 0 && r.n !== n && r.quote);
    return { questionId: a?.questionId ?? '', n, quote: fix.quote, problem: fix.problem.trim(), rewrite: fix.rewrite.trim(), repeats, why: fix.why?.trim() ?? '' };
  }
  if (session.summary) return null;
  const target = pickRetryAnswer(session);
  if (!target?.feedback) return null;
  const n = firsts.indexOf(target) + 1;
  // "확인해 볼 것"은 고칠 점이 아니라 공부할 것이라 건너뛴다
  const tip = target.feedback.improvements?.find((x) => !isCheckItem(x))?.trim();
  if (tip) return { questionId: target.questionId, n, quote: quotedIn(tip, target.transcript), problem: tip, rewrite: '' };
  const awk = target.feedback.awkwardExpressions?.[0];
  if (awk) return { questionId: target.questionId, n, quote: awk.original, problem: awk.reason || '이 말은 면접에서 고쳐 말하는 게 좋아요.', rewrite: awk.suggestion };
  return null;
}

/** 조언 속 따옴표 안의 말 중 답변에 실제로 있는 것. 없으면 빈 문자열 */
function quotedIn(tip: string, transcript: string): string {
  const said = squash(transcript);
  for (const m of tip.matchAll(/["“'‘]([^"”'’]{2,60})["”'’]/g)) if (squash(m[1]).length >= 2 && said.includes(squash(m[1]))) return m[1].trim();
  return '';
}

/**
 * 다시 답할 질문 고르기. 판단은 이미 받은 AI 평가로 한다:
 * 1) AI 정리가 고칠 점을 집은 답변 2) 답변 평가 점수(내용과 적합도)가 가장 낮은 답변 3) 평가가 없으면 첫 답변.
 * 나중에 Decision AI로 옮길 때 이 함수만 바꾸면 된다.
 */
export function pickRetryAnswer(session: InterviewSession): AnswerRecord | null {
  const firsts = firstAttempts(session).filter((a) => a.transcript.trim());
  if (!firsts.length) return null;
  const fixN = session.summary?.topFix?.answerNumber ?? 0;
  const byFix = fixN >= 1 ? session.answers[fixN - 1] : undefined;
  if (byFix) return firsts.find((a) => a.questionId === byFix.questionId) ?? byFix;
  const scored = firsts.filter((a) => a.feedback);
  if (scored.length) return [...scored].sort((a, b) => a.feedback!.contentScore + a.feedback!.fitScore - (b.feedback!.contentScore + b.feedback!.fitScore))[0];
  return firsts[0];
}

/** 이번 연습에서 센 말버릇. 말한 그대로 받아 적은 답변만 센다. 셀 수 있는 답변이 없으면 null */
export function fillerTally(session: InterviewSession): { total: number; words: { word: string; count: number }[] } | null {
  const counted = firstAttempts(session).filter(fillersCount);
  if (!counted.length) return null;
  const by = new Map<string, number>();
  for (const a of counted) for (const f of a.metrics.fillers) by.set(f.word, (by.get(f.word) ?? 0) + f.count);
  const words = [...by.entries()].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);
  return { total: words.reduce((s, w) => s + w.count, 0), words };
}

export interface RetryChange {
  text: string;
  better: boolean | null;
}

/**
 * 같은 질문을 다시 답한 전후를 한 줄씩. 잴 수 있는 것만 말한다.
 * 예: "음"이 7번에서 3번으로 줄었어요
 */
export function retryChanges(before: AnswerRecord, after: AnswerRecord): RetryChange[] {
  const out: RetryChange[] = [];
  if (fillersCount(before) && fillersCount(after)) {
    const top = [...before.metrics.fillers].sort((a, b) => b.count - a.count)[0];
    if (top) {
      const now = after.metrics.fillers.find((f) => f.word === top.word)?.count ?? 0;
      const w = `"${top.word}"${withJosa(top.word, '이', '가').slice(-1)}`;
      out.push(
        now < top.count
          ? { text: `${w} ${top.count}번에서 ${now}번으로 줄었어요`, better: true }
          : now > top.count
            ? { text: `${w} ${top.count}번에서 ${now}번으로 늘었어요`, better: false }
            : { text: `${w} 그대로 ${now}번이에요`, better: null },
      );
    } else if (after.metrics.fillerTotal > 0) {
      out.push({ text: `말버릇이 0번에서 ${after.metrics.fillerTotal}번으로 늘었어요`, better: false });
    }
  }
  if (!before.typed && !after.typed && before.metrics.timeStatus === 'over' && after.metrics.timeStatus !== 'over') {
    out.push({ text: `${before.metrics.durationSec}초 걸리던 답을 ${after.metrics.durationSec}초 안에 끝냈어요`, better: true });
  }
  if (before.feedback && after.feedback && before.feedback.contentScore !== after.feedback.contentScore) {
    const up = after.feedback.contentScore > before.feedback.contentScore;
    out.push({ text: `내용 점수가 ${before.feedback.contentScore}점에서 ${after.feedback.contentScore}점으로 ${up ? '올랐어요' : '내려갔어요'}`, better: up });
  }
  return out;
}
