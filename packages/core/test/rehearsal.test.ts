import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillerTally, latestRehearsal, pickRetryAnswer, rehearsalGoal, rehearsalQuestions, retryChanges, topFixOf, type AnswerRecord, type Goal, type InterviewQuestion, type InterviewSession } from '../src/index.ts';

const today = new Date(2026, 9, 19, 21, 0);
const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '테스트', role: '마케팅', postingText: '', extraNotes: '', interviewDate: '', createdAt: '2026-10-01', ...patch });

const q = (id: string, category: InterviewQuestion['category'] = 'experience', text = `${id} 질문`): InterviewQuestion => ({ id, text, category, intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

const answer = (id: string, patch: Partial<AnswerRecord> = {}, fillers: { word: string; count: number }[] = []): AnswerRecord =>
  ({
    questionId: id,
    question: q(id),
    transcript: `${id} 답변입니다`,
    rawTranscript: '',
    segments: [],
    pauses: [],
    durationMs: 60000,
    metrics: { measured: true, wordsMeasured: true, fillers, fillerTotal: fillers.reduce((s, f) => s + f.count, 0), timeStatus: 'ok', durationSec: 60 },
    ...patch,
  }) as unknown as AnswerRecord;

const fb = (content: number, fit = content) => ({ contentScore: content, fitScore: fit, deliveryScore: 70, awkwardExpressions: [] }) as unknown as AnswerRecord['feedback'];

const session = (answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 's1', createdAt: '2026-10-19T12:00:00.000Z', goalId: 'g1', questions: answers.map((a) => a.question), answers, status: 'completed', ...patch }) as unknown as InterviewSession;

test('rehearsalGoal: 면접이 내일인 목표만 (당일은 워밍업이 따로 있다)', () => {
  assert.equal(rehearsalGoal([goal({ interviewDate: '2026-10-22' })], today), null);
  assert.equal(rehearsalGoal([goal({ interviewDate: '2026-10-18' })], today), null);
  assert.equal(rehearsalGoal([goal({ interviewDate: '2026-10-19' })], today), null);
  const g = rehearsalGoal([goal({ id: 'a', interviewDate: '2026-10-20' }), goal({ id: 'b', interviewDate: '2026-10-19' })], today);
  assert.equal(g?.id, 'a');
  assert.equal(rehearsalGoal([goal({ interviewDate: '2026-10-20', archivedAt: '2026-10-19' })], today), null);
});

test('rehearsalQuestions: 1분 자기소개와 지원 동기를 꼭 넣고 회사 질문 셋을 붙인다', () => {
  const qs = rehearsalQuestions([q('q1', 'intro'), q('q2'), q('q3', 'motivation'), q('q4', 'culture'), q('q5', 'past'), q('q6')]);
  assert.equal(qs.length, 5);
  assert.deepEqual(qs.map((x) => x.category), ['intro', 'motivation', 'experience', 'culture', 'past']);
  assert.equal(qs[0].timeLimitSec, 60);
  assert.equal(new Set(qs.map((x) => x.id)).size, 5);
});

test('latestRehearsal: 이 목표의 최근 연습만, 사흘 지난 것은 빼고', () => {
  const s = (id: string, createdAt: string, rehearsal = true) => ({ id, goalId: 'g1', createdAt, rehearsal: rehearsal ? { step: 'answer' } : undefined }) as unknown as InterviewSession;
  assert.equal(latestRehearsal([s('old', '2026-10-10T00:00:00Z'), s('plain', '2026-10-19T00:00:00Z', false), s('new', '2026-10-19T01:00:00Z')], 'g1', today)?.id, 'new');
  assert.equal(latestRehearsal([s('old', '2026-10-10T00:00:00Z')], 'g1', today), null);
});

test('pickRetryAnswer: AI가 고칠 점을 집은 답변, 없으면 평가 점수가 가장 낮은 답변', () => {
  const a = [answer('r1', { feedback: fb(80) }), answer('r2', { feedback: fb(50) }), answer('r3', { feedback: fb(70) })];
  assert.equal(pickRetryAnswer(session(a))?.questionId, 'r2');
  const withFix = session(a, { summary: { topFix: { answerNumber: 3, quote: '', problem: '결과가 없어요', rewrite: '' } } as never });
  assert.equal(pickRetryAnswer(withFix)?.questionId, 'r3');
  assert.equal(pickRetryAnswer(session([answer('r1'), answer('r2')]))?.questionId, 'r1');
});

test('topFixOf: AI 정리의 고칠 점을 쓰고, 정리가 없으면 가장 아쉬운 답변의 평가에서', () => {
  const a = [
    answer('r1', { feedback: fb(80) }),
    answer('r2', { transcript: '그래서 열심히 했습니다', feedback: { ...fb(40)!, improvements: ['"열심히 했습니다" 뒤에 결과를 붙이기'], awkwardExpressions: [{ original: '열심히 했습니다', suggestion: '손님 재방문이 늘었습니다', reason: '결과가 없어요' }] } }),
  ];
  const fromSummary = topFixOf(session(a, { summary: { topFix: { answerNumber: 2, quote: 'r2 답변', problem: '결과가 빠졌어요', rewrite: '바꾼 말' } } as never }));
  assert.deepEqual(fromSummary, { questionId: 'r2', n: 2, quote: 'r2 답변', problem: '결과가 빠졌어요', rewrite: '바꾼 말', repeats: [], why: '' });
  // 같은 약점이 되풀이된 다른 답은 몇 번째 질문인지로 바꾼다
  const repeated = topFixOf(session(a, { summary: { topFix: { answerNumber: 2, quote: 'r2 답변', problem: '두 답 모두 결과가 빠졌어요', rewrite: '', repeats: [{ answerNumber: 1, quote: 'r1 답변' }, { answerNumber: 2, quote: '같은 답' }], why: '해낸 일이 안 보여요' } } as never }));
  assert.deepEqual(repeated?.repeats, [{ n: 1, quote: 'r1 답변' }]);
  assert.equal(repeated?.why, '해낸 일이 안 보여요');
  // 고칠 점이 없던 예전 정리면 예전 화면을 쓴다
  assert.equal(topFixOf(session(a, { summary: { topPriorities: [] } as never })), null);
  const fallback = topFixOf(session(a));
  assert.deepEqual([fallback?.quote, fallback?.n, fallback?.problem], ['열심히 했습니다', 2, '"열심히 했습니다" 뒤에 결과를 붙이기']);
  assert.equal(topFixOf(session([answer('r1')])), null);
});

test('fillerTally와 retryChanges: "음"이 7번에서 3번으로', () => {
  const before = answer('r2', { feedback: fb(55) }, [{ word: '음', count: 7 }, { word: '어', count: 2 }]);
  const after = answer('r2', { feedback: fb(70) }, [{ word: '음', count: 3 }]);
  assert.deepEqual(fillerTally(session([before, answer('r3', {}, [{ word: '어', count: 1 }])])), { total: 10, words: [{ word: '음', count: 7 }, { word: '어', count: 3 }] });
  const lines = retryChanges(before, after);
  assert.equal(lines[0].text, '"음"이 7번에서 3번으로 줄었어요');
  assert.equal(lines[1].text, '내용 점수가 55점에서 70점으로 올랐어요');
  // 글로 답했으면 말버릇은 견주지 않는다
  assert.equal(retryChanges({ ...before, typed: true }, after).some((l) => l.text.includes('음')), false);
  assert.equal(fillerTally(session([{ ...before, typed: true }])), null);
});
