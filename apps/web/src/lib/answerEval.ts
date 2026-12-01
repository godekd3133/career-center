import { addFeedbackToWeakness, updateWeaknessMap, type AnswerRecord, type InterviewSession, type Profile } from '@cc/core';
import { api, NEED_AI, skippedOf, type EvaluatedFeedback } from './api.ts';
import { readWeakness, sessionDigest, writeWeakness } from './store.ts';

/**
 * 답변 평가를 면접 화면과 결과 화면이 같게 하도록 모았다.
 * - 같은 맥락(꼬리질문이면 앞 질문과 답, 남은 질문, 앞 답들, 받아쓰기 조각)을 보낸다
 * - 실패하면 잠깐 쉬었다가 두 번 더 해 본다
 * - 면접을 마친 뒤 늦게 온 평가는 약점 지도에 한 번만 더한다
 */

/** 같은 답인지 (객체가 바뀌어도 질문과 길이가 같으면 같은 답) */
export const sameAnswer = (a: AnswerRecord, b: AnswerRecord) => a === b || (a.questionId === b.questionId && a.durationMs === b.durationMs && a.transcript === b.transcript);

/** 꼬리질문 답이면 앞 질문과 답, 면접관이 집은 말을 평가에 함께 보낸다. 막힌 곳을 어떻게 말하면 되는지 앞 답의 사실로 보여 주게 */
export function followUpContext(s: InterviewSession, record: AnswerRecord) {
  const probe = record.question.followUp;
  if (!record.question.id.endsWith('-f')) return undefined;
  const parentId = record.question.id.slice(0, -2);
  const parent = s.answers.find((a) => a.questionId === parentId);
  if (!parent) return undefined;
  return { question: parent.question.text, transcript: parent.transcript, quote: probe?.quote ?? null, probe: probe?.probe ?? null };
}

/** 평가에 보낼 값 */
export function evaluateArgs(s: InterviewSession, record: AnswerRecord, opts: { profile: Profile; tone?: 'cheer' | 'plain' | 'direct' }) {
  const at = s.questions.findIndex((q) => q.id === record.questionId);
  return {
    provider: s.provider,
    target: s.target,
    insight: s.insight,
    question: record.question,
    transcript: record.transcript,
    metrics: record.metrics,
    // 이 회사에 쓴 자소서도 함께 보내야 자소서와 다르게 말한 곳을 짚는다
    profileDigest: sessionDigest(opts.profile, s),
    tone: opts.tone,
    typed: record.typed,
    upcoming: at >= 0 ? s.questions.slice(at + 1).map((q) => q.text) : [],
    followUpOf: followUpContext(s, record),
    segments: record.typed ? undefined : record.segments,
    pauses: record.typed ? undefined : record.pauses,
    // 같은 문장을 여러 답에 되풀이했는지 보려고 앞 답들을 함께 보낸다
    earlier: s.answers.filter((a) => !sameAnswer(a, record)).map((a) => ({ transcript: a.transcript, typed: a.typed })),
  };
}

/** 실패하면 쉬었다가 다시 해 보는 간격. 처음 한 번 + 두 번 더 */
export const EVAL_RETRY_DELAYS_MS = [2000, 6000];

/** 다시 해 봐도 같을 실패 (취소, AI 미선택, 한도) */
const final = (e: unknown) => {
  const err = e as Error;
  return err?.name === 'AbortError' || err?.name === 'RestError' || err?.message === NEED_AI;
};

/** 평가를 받는다. 실패하면 두 번까지 다시 해 보고, 그래도 안 되면 마지막 오류를 던진다 */
export async function evaluateWithRetry(args: Parameters<typeof api.evaluate>[0], signal?: AbortSignal): Promise<EvaluatedFeedback> {
  let last: unknown;
  for (let i = 0; i <= EVAL_RETRY_DELAYS_MS.length; i++) {
    try {
      return await api.evaluate(args, signal);
    } catch (e) {
      last = e;
      if (final(e) || signal?.aborted || i === EVAL_RETRY_DELAYS_MS.length) break;
      await new Promise((r) => setTimeout(r, EVAL_RETRY_DELAYS_MS[i]));
    }
  }
  throw last;
}

/** 약점 지도에 넣을 답. 살펴보지 않은 답(너무 짧음, 영어로 답함)의 정해 둔 평가는 넣지 않는다 */
export const forWeakness = (a: AnswerRecord): AnswerRecord => (skippedOf(a.feedback) ? { ...a, feedback: undefined } : a);

/** 평가까지 약점 지도에 넣을 수 있는 답인지 */
const feedbackUsable = (a: AnswerRecord) => !!a.feedback && !skippedOf(a.feedback) && !a.feedbackDisputed;

/**
 * 면접을 마칠 때 약점 지도에 넣을 첫 답들. 아직 평가를 기다리는 답은 빼 두고 평가가 오면 settleLateWeakness로 넣는다.
 * 돌려준 weaknessApplied를 기록에 남긴다
 */
export function applyFinishWeakness(s: InterviewSession) {
  const firsts = s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
  const ready = firsts.filter((a) => a.feedback || a.feedbackError);
  const weakness = updateWeaknessMap(readWeakness(), ready.map(forWeakness));
  writeWeakness(weakness);
  return { weakness, weaknessApplied: ready.map((a) => ({ q: a.questionId, feedback: feedbackUsable(a) })) };
}

/**
 * 면접을 마친 뒤 평가가 온 첫 답을 약점 지도에 넣는다.
 * 아직 넣지 않은 답이면 통째로, 평가 없이 넣어 둔 답이면 평가가 있어야 생기는 것만 더한다. 바뀐 기록을 돌려준다
 */
export function settleLateWeakness(s: InterviewSession, a: AnswerRecord): InterviewSession {
  // 아직 마치지 않았거나 예전 기록이면 마칠 때 함께 넣는다
  if (!s.weaknessApplied) return s;
  const first = s.answers.find((x) => x.questionId === a.questionId);
  if (!first || !sameAnswer(first, a)) return s;
  const prev = s.weaknessApplied.find((w) => w.q === a.questionId);
  const usable = feedbackUsable(a);
  if (prev && (prev.feedback || !usable)) return s;
  if (!prev && !a.feedback && !a.feedbackError) return s;
  writeWeakness(prev ? addFeedbackToWeakness(readWeakness(), a) : updateWeaknessMap(readWeakness(), [forWeakness(a)]));
  return { ...s, weaknessApplied: [...s.weaknessApplied.filter((w) => w.q !== a.questionId), { q: a.questionId, feedback: usable }] };
}

/** 이 질문에 몇 번째로 답하는지 (0부터). 녹음 저장 칸에 쓴다 */
export const attemptOf = (s: InterviewSession, questionId: string) => s.answers.filter((a) => a.questionId === questionId).length;
