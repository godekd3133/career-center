import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  computeGrowth,
  docMismatches,
  outcomesByGoal,
  retryChanges,
  retryReason,
  retryTarget,
  trustedFeedback,
  weakestScore,
  type AnswerRecord,
  type Goal,
  type InterviewQuestion,
  type InterviewSession,
} from '../src/index.ts';

const q = (id: string): InterviewQuestion => ({ id, text: `${id} 질문`, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

function answer(id: string, content: number, fit = content, disputed = false): AnswerRecord {
  const transcript = '저는 고객 문의를 정리해서 처리 시간을 30% 줄였습니다.';
  const metrics = analyzeSpeech({ transcript, durationMs: 60_000, timeLimitSec: 90, verbatim: true });
  return {
    questionId: id,
    question: q(id),
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics: { ...metrics, deliveryScore: 90 },
    feedback: { contentScore: content, fitScore: fit, deliveryScore: 70, improvements: [], awkwardExpressions: [], consistencyIssues: [], traitFit: [], structure: { hasResult: true, hasAction: true } } as unknown as AnswerRecord['feedback'],
    ...(disputed ? { feedbackDisputed: '2026-10-23T00:00:00Z' } : {}),
  };
}

const session = (answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's', createdAt: '2026-10-20T03:00:00Z', provider: 'demo', target: { company: '토스', role: '마케팅' }, questions: answers.map((a) => a.question), answers, status: 'completed', kind: 'goal', ...patch }) as unknown as InterviewSession;

test('trustedFeedback: 틀렸다고 표시한 평가는 없는 것으로 본다', () => {
  assert.equal(trustedFeedback(answer('a', 70, 70, true)), undefined);
  assert.equal(trustedFeedback(answer('a', 70))?.contentScore, 70);
});

test('computeGrowth: 틀렸다고 표시한 평가는 적합도 평균과 연습량 모두에서 뺀다', () => {
  const only = computeGrowth({ sessions: [session([answer('a', 50)])], cards: [], quests: [] });
  const withDisputed = computeGrowth({ sessions: [session([answer('a', 50), answer('b', 100, 100, true)])], cards: [], quests: [] });
  assert.ok(only.fit > 0);
  assert.equal(withDisputed.fit, only.fit);
});

test('computeGrowth: 다시 답한 평가가 틀렸다고 표시되면 나아진 만큼에 넣지 않는다', () => {
  const s = session([answer('a', 50), answer('a', 100, 100, true)]);
  assert.equal(computeGrowth({ sessions: [s], cards: [], quests: [] }).fit, computeGrowth({ sessions: [session([answer('a', 50)])], cards: [], quests: [] }).fit);
});

test('outcomesByGoal: 지원 기록 비교에도 틀렸다고 표시한 평가는 넣지 않는다', () => {
  const goal = { id: 'g', company: '토스', role: '마케팅', postingText: '', extraNotes: '', interviewDate: '2026-10-25' } as Goal;
  const s = session([answer('a', 50, 60), answer('b', 100, 100, true)], { goalId: 'g' });
  const [o] = outcomesByGoal([goal], [s], []);
  assert.equal(o.practice.content, 50);
  assert.equal(o.practice.fit, 60);
});

test('retry: 틀렸다고 표시한 평가의 점수로 다시 답할 질문을 고르지 않는다', () => {
  const s = session([answer('a', 70), answer('b', 10, 10, true)]);
  assert.equal(retryTarget(s)?.first.questionId, 'a');
  assert.equal(weakestScore(answer('b', 10, 10, true)), 90, '평가를 빼면 전달력만 남는다');
  assert.equal(retryReason(answer('b', 10, 10, true)), '');
});

test('retryChanges: 한쪽 평가가 틀렸다고 표시되면 내용 점수를 견주지 않는다', () => {
  assert.ok(!retryChanges(answer('a', 50), answer('a', 90, 90, true)).some((c) => c.text.includes('내용 점수')));
  assert.ok(retryChanges(answer('a', 50), answer('a', 90)).some((c) => c.text.includes('내용 점수')));
});

test('docMismatches: 다시 답한 평가가 틀렸다고 표시되면 고친 것으로 보지 않는다', () => {
  const first = answer('a', 60);
  first.feedback!.consistencyIssues = ['서류에는 6개월, 답에는 1년'] as never;
  assert.equal(docMismatches(session([first, answer('a', 90, 90, true)]))[0].fixed, false);
  assert.equal(docMismatches(session([first, answer('a', 90)]))[0].fixed, true);
});
