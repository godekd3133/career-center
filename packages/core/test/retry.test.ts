import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, earlierAnswer, retryChanges, retryReason, retryDue, retryHref, retryTarget, todayTasks, type AnswerRecord, type InterviewQuestion, type InterviewSession } from '../src/index.ts';

const today = new Date(2026, 9, 24, 10, 0);
const q = (id: string, text = `${id} 질문`): InterviewQuestion => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

function answer(id: string, opts: { content?: number; delivery?: number; typed?: boolean; text?: string } = {}): AnswerRecord {
  const transcript = '저는 고객 문의를 정리해서 처리 시간을 30% 줄였습니다.';
  const metrics = analyzeSpeech({ transcript, durationMs: 60_000, timeLimitSec: 90, verbatim: true });
  return {
    questionId: id,
    question: q(id, opts.text),
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics: { ...metrics, deliveryScore: opts.delivery ?? 90 },
    typed: opts.typed,
    feedback: opts.content === undefined ? undefined : ({ contentScore: opts.content, fitScore: opts.content, deliveryScore: 70, improvements: [], awkwardExpressions: [] } as unknown as AnswerRecord['feedback']),
  };
}

const session = (id: string, createdAt: string, answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id, createdAt, provider: 'demo', target: { company: '테스트', role: '마케팅' }, questions: answers.map((a) => a.question), answers, status: 'completed', kind: 'goal', ...patch }) as unknown as InterviewSession;

test('retryTarget: 가장 아쉬운 질문과, 이 결과 안에서 다시 답했는지', () => {
  const s = session('s1', '2026-10-23T03:00:00Z', [answer('a', { content: 85 }), answer('b', { content: 55 })]);
  const t = retryTarget(s)!;
  assert.equal(t.first.questionId, 'b');
  assert.equal(t.n, 2);
  assert.equal(t.weak, true);
  assert.equal(t.latest, null);
  const again = retryTarget({ ...s, answers: [...s.answers, answer('b', { content: 75 })] })!;
  assert.equal(again.latest?.feedback?.contentScore, 75);
  // 점수가 다 좋으면 다시 답하자고 조르지 않는다
  assert.equal(retryTarget(session('s2', '2026-10-23T03:00:00Z', [answer('a', { content: 90 })]))?.weak, false);
  // "이 평가 틀렸어요"를 누른 답은 권하지 않는다
  assert.equal(retryTarget(session('s3', '2026-10-23T03:00:00Z', [{ ...answer('a', { content: 40 }), feedbackDisputed: '2026-10-23' }])), null);
});

test('retryTarget: 전달력이 낮으면 내용 점수가 좋아도 다시 답할 만하다', () => {
  assert.equal(retryTarget(session('s1', '2026-10-23T03:00:00Z', [answer('a', { content: 88, delivery: 66 })]))?.weak, true);
});

test('retryDue: 최근 사흘 안 면접에서 아직 다시 답하지 않은 약한 질문', () => {
  const yesterday = session('y', '2026-10-23T03:00:00Z', [answer('a', { content: 60 })]);
  const due = retryDue([yesterday], today)!;
  assert.equal(due.session.id, 'y');
  assert.equal(due.when, '어제');
  // 그 결과에서 다시 답했으면 끝
  assert.equal(retryDue([{ ...yesterday, answers: [...yesterday.answers, answer('a', { content: 80 })] }], today), null);
  // 나중 연습(오늘의 3분 면접)에서 같은 질문에 답했어도 끝
  const daily = session('d', '2026-10-24T00:30:00Z', [answer('daily', { content: 70, text: 'a 질문' })], { kind: 'drill', drill: 'daily' });
  assert.equal(retryDue([yesterday, daily], today), null);
  // 사흘 지난 면접과 끝내지 않은 면접은 권하지 않는다
  assert.equal(retryDue([session('old', '2026-10-20T03:00:00Z', [answer('a', { content: 40 })])], today), null);
  assert.equal(retryDue([session('wip', '2026-10-23T03:00:00Z', [answer('a', { content: 40 })], { status: 'in-progress' })], today), null);
  // 전날 30분 연습은 그 안의 다시 답하기 단계가 맡는다
  assert.equal(retryDue([session('r', '2026-10-23T03:00:00Z', [answer('a', { content: 40 })], { rehearsal: { step: 'retry' } })], today), null);
});

test('todayTasks: 다시 답할 질문이 있으면 앞쪽에, 결과 화면의 다시 답하기로 바로 간다', () => {
  const s = session('y', '2026-10-23T03:00:00Z', [answer('a', { content: 60 })], { kind: 'drill', target: { company: '오늘의 3분 면접', role: '기본기 연습' } as InterviewSession['target'] });
  const tasks = todayTasks({ goals: [], cards: [], quests: [], sessions: [s], weakness: {}, today });
  const retry = tasks.find((t) => t.kind === 'retry')!;
  assert.equal(retry.title, '어제 아쉬웠던 질문 다시 답하기');
  assert.equal(retry.href, retryHref('y'));
  assert.ok(tasks.indexOf(retry) <= 1);
  // 다시 답하고 나면 할 일에서 빠진다
  const after = todayTasks({ goals: [], cards: [], quests: [], sessions: [{ ...s, answers: [...s.answers, answer('a', { content: 85 })] }], weakness: {}, today });
  assert.equal(after.some((t) => t.kind === 'retry'), false);
});

test('earlierAnswer: 다른 날 같은 질문에 답한 지난 답과 견준다', () => {
  const before = session('s1', '2026-10-20T03:00:00Z', [answer('a', { content: 50, delivery: 66 })]);
  const now = session('s2', '2026-10-24T00:00:00Z', [answer('daily', { content: 80, delivery: 92, text: 'a  질문' })]);
  const hit = earlierAnswer([before, now], now, now.answers[0].question)!;
  assert.equal(hit.answer.feedback?.contentScore, 50);
  assert.equal(earlierAnswer([before, now], before, before.answers[0].question), null);
  // 전달력 변화도 한 줄로 말한다
  assert.ok(retryChanges(hit.answer, now.answers[0]).some((c) => c.text === '전달력이 66점에서 92점으로 올랐어요' && c.better));
});

test('retryReason: 일반 문구 대신 이 답에서 잰 것 하나', () => {
  const a = answer('a', { content: 60, text: '마케팅에 왜 지원했어요?' });
  const um = { ...a, metrics: { ...a.metrics, wordsMeasured: true, fillers: [{ word: '음', count: 5 }, { word: '어', count: 1 }] } };
  assert.equal(retryReason(um), '"음"이 5번 나왔어요');
  assert.equal(retryReason({ ...a, metrics: { ...a.metrics, fillers: [], timeStatus: 'over', durationSec: 150, timeLimitSec: 90 } }), '90초 질문에 150초 동안 답했어요');
  assert.equal(retryReason({ ...a, metrics: { ...a.metrics, fillers: [], deliveryScore: 66 } }), '전달력이 66점이었어요');
  assert.equal(retryReason({ ...a, metrics: { ...a.metrics, fillers: [] } }), '내용 점수가 60점이었어요');
  // 받아쓰기가 말버릇을 지웠으면 말버릇 수는 쓰지 않는다
  assert.equal(retryReason({ ...um, metrics: { ...um.metrics, wordsMeasured: false } }), '내용 점수가 60점이었어요');
  // 오늘 할 일 말풍선에 실제 질문과 잰 값이 그대로 들어간다
  const s = session('y', '2026-10-23T03:00:00Z', [um]);
  const t = todayTasks({ goals: [], cards: [], quests: [], sessions: [s], weakness: {}, today }).find((x) => x.kind === 'retry')!;
  assert.equal(t.say, '어제 "마케팅에 왜 지원했어요?"에서 "음"이 5번 나왔어요. 다시 답해 볼까요?');
});

test('retryTarget.quote: AI 정리가 집은 말이 실제 답에 있을 때만', () => {
  const a = answer('a', { content: 60 });
  const withFix = (quote: string) => session('s', '2026-10-23T03:00:00Z', [a], { summary: { topFix: { answerNumber: 1, quote, problem: '결과가 흐려요', rewrite: '' } } as never });
  assert.equal(retryTarget(withFix('처리 시간을 30% 줄였습니다'))?.quote, '처리 시간을 30% 줄였습니다');
  assert.equal(retryTarget(withFix('하지 않은 말'))?.quote, '');
});
