import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addQueued,
  carryTargets,
  debriefPracticedMatch,
  matchPracticed,
  practicedLine,
  practicedQuestions,
  askedSimilarity,
  questionTokens,
  questionsToCarry,
  queuedPracticeQuestions,
  rejectLeftovers,
  SIMILAR_AT,
  speakingGain,
  unpracticedToQueue,
  type AnswerRecord,
  type Goal,
  type InterviewSession,
  type Quest,
} from '../src/index.ts';

const question = (id: string, text: string) => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

const answer = (id: string, text: string, transcript: string, m: { fillerPerMin?: number; delivery?: number } = {}): AnswerRecord =>
  ({
    questionId: id,
    question: question(id, text),
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60000,
    metrics: { measured: true, wordsMeasured: true, fillerPerMin: m.fillerPerMin ?? 2, deliveryScore: m.delivery ?? 70, fillers: [], fillerTotal: 0 },
  }) as unknown as AnswerRecord;

const session = (id: string, createdAt: string, answers: AnswerRecord[], extra: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id, createdAt, provider: 'demo', target: {}, insight: {}, questions: answers.map((a) => a.question), answers, status: 'completed', goalId: 'g1', ...extra }) as unknown as InterviewSession;

const goal = (extra: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '토스', role: '프로덕트 매니저', postingText: '', extraNotes: '', interviewDate: '2026-11-05', createdAt: '2026-10-01T00:00:00Z', ...extra });

test('같은 걸 묻는 질문은 말이 달라도 비슷하다고 본다', () => {
  assert.equal(askedSimilarity('자기소개 해 주세요', '자기소개 해주세요.'), 1);
  assert.ok(askedSimilarity('1분 자기소개 부탁드립니다', '자기소개 해 주세요') >= SIMILAR_AT);
  assert.ok(askedSimilarity('왜 우리 회사인가요?', '우리 회사에 지원한 이유는 무엇인가요?') >= SIMILAR_AT);
  assert.ok(askedSimilarity('팀에서 갈등을 해결한 경험을 말해 주세요', '팀원과 갈등이 있었을 때 어떻게 해결했나요?') >= SIMILAR_AT);
  assert.ok(askedSimilarity('가장 어려웠던 프로젝트는 무엇인가요', '힘들었던 프로젝트 경험을 말씀해 주세요') >= SIMILAR_AT);
  assert.ok(askedSimilarity('자기 소개 해 주세요', '자기소개 부탁드려요') >= SIMILAR_AT);
});

test('다른 걸 묻는 질문은 짝짓지 않는다', () => {
  assert.ok(askedSimilarity('입사 후 5년 뒤 모습은 어떤가요?', '팀에서 갈등을 해결한 경험을 말해 주세요') < SIMILAR_AT);
  assert.ok(askedSimilarity('본인의 단점은 무엇인가요?', '본인의 장점은 무엇인가요?') < SIMILAR_AT);
  assert.ok(askedSimilarity('프로그램 개발 경험이 있나요', '프로젝트에서 맡은 역할은요') < SIMILAR_AT);
  assert.equal(askedSimilarity('', '자기소개'), 0);
});

test('알맹이 낱말은 조사와 말끝을 떼고 묻는 말을 뺀다', () => {
  assert.deepEqual(questionTokens('협업했던 경험에서는 무엇을 배웠나요?'), ['협업', '경험', '배웠나']);
  assert.deepEqual(questionTokens('왜 지원했나요'), ['이유', '지원']);
});

const sessions = [
  session('s1', '2026-11-01T10:00:00Z', [answer('q1', '1분 자기소개 부탁드립니다', '안녕하세요 저는'), answer('q2', '갈등을 해결한 경험을 말해 주세요', '처음 답'), answer('q2', '갈등을 해결한 경험을 말해 주세요', '다시 한 답')]),
  session('s2', '2026-11-04T10:00:00Z', [answer('q1', '우리 회사에 지원한 이유는 무엇인가요?', '토스는')], { rehearsal: { step: 'done' } }),
  session('s3', '2026-11-03T10:00:00Z', [answer('daily', '실패한 경험과 배운 점을 말해 주세요', '실패는')], { goalId: undefined, kind: 'drill', drill: 'daily' }),
  session('s4', '2026-11-02T10:00:00Z', [answer('probe1', '자소서의 30% 개선은 어떻게 쟀나요?', '측정은')]),
  session('other', '2026-11-02T10:00:00Z', [answer('q1', '입사 후 포부를 말해 주세요', '저는')], { goalId: 'g2' }),
  session('after', '2026-11-06T10:00:00Z', [answer('q1', '5년 뒤 모습은 어떤가요', '저는')]),
];

test('이 목표로 연습한 질문: 목표 없는 연습 탭 기록은 넣고 다른 목표 기록과 면접 뒤 연습은 뺀다', () => {
  const list = practicedQuestions(goal(), sessions, '2026-11-05');
  assert.deepEqual(
    list.map((p) => [p.text, p.source]),
    [
      ['1분 자기소개 부탁드립니다', 'mock'],
      ['갈등을 해결한 경험을 말해 주세요', 'mock'],
      ['자소서의 30% 개선은 어떻게 쟀나요?', 'probe'],
      ['실패한 경험과 배운 점을 말해 주세요', 'daily'],
      ['우리 회사에 지원한 이유는 무엇인가요?', 'rehearsal'],
    ],
  );
  const conflict = list.find((p) => p.text.startsWith('갈등'))!;
  assert.equal(conflict.firstAnswer, '처음 답');
  assert.equal(conflict.retryAnswer, '다시 한 답');
  assert.equal(list[0].retryAnswer, null);
});

test('받은 질문 6개 중 4개는 미리 연습했어요', () => {
  const debrief = {
    date: '2026-11-05',
    questions: [
      { text: '자기소개 해 주세요', felt: 'good' as const },
      { text: '왜 토스에 지원했나요?', felt: 'good' as const },
      { text: '팀원과 갈등이 있었을 때 어떻게 해결했나요?', felt: 'meh' as const },
      { text: '실패했던 경험이 있나요?', felt: 'good' as const },
      { text: '5년 뒤 모습은 어떤가요?', felt: 'meh' as const },
      { text: '최근 써 본 앱 중 아쉬운 점은?', felt: 'good' as const },
    ],
  };
  const m = debriefPracticedMatch(goal(), debrief, sessions);
  assert.equal(m.total, 6);
  assert.equal(m.practicedCount, 4);
  assert.equal(practicedLine(m), '받은 질문 6개 중 4개는 미리 연습했어요');
  assert.equal(m.pairs[2].practiced?.retryAnswer, '다시 한 답');
  assert.equal(m.pairs[1].practiced?.source, 'rehearsal');
  // 면접 뒤에 한 연습은 미리 한 연습이 아니다
  assert.equal(m.pairs[4].practiced, null);

  const queued = unpracticedToQueue(goal(), { round: '1차 면접' }, m, 'now');
  assert.deepEqual(queued.map((q) => q.text), ['5년 뒤 모습은 어떤가요?', '최근 써 본 앱 중 아쉬운 점은?']);
  assert.equal(queued[0].from, 'unpracticed');
});

test('연습 문구는 모두, 하나도 없을 때를 따로 말한다', () => {
  assert.equal(practicedLine({ total: 3, practicedCount: 3 }), '받은 질문 3개 모두 미리 연습했어요');
  assert.equal(practicedLine({ total: 2, practicedCount: 0 }), '받은 질문 2개는 이번에 처음 받은 질문이에요');
  assert.equal(practicedLine({ total: 0, practicedCount: 0 }), '');
});

test('짝이 여럿이면 다시 답한 연습을 고른다', () => {
  const list = practicedQuestions(goal(), [
    session('a', '2026-11-01T00:00:00Z', [answer('q', '자기소개 해 주세요', '첫')]),
    session('b', '2026-11-02T00:00:00Z', [answer('q', '자기소개 해 주세요', '둘'), answer('q', '자기소개 해 주세요', '다시')]),
    session('c', '2026-11-03T00:00:00Z', [answer('q', '자기소개 해 주세요', '셋')]),
  ]);
  const m = matchPracticed([{ text: '자기소개 해주세요' }], list);
  assert.equal(m.pairs[0].practiced?.sessionId, 'b');
});

test('다른 목표로 가져갈 질문: 아쉬웠던 것 먼저, 같은 질문은 한 번만', () => {
  const g = goal({
    debriefs: [
      { id: 'd1', date: '2026-11-05', round: '1차 면접', outcome: 'fail', note: '', questions: [{ text: '자기소개 해 주세요', felt: 'good' }, { text: '갈등 경험', felt: 'meh' }] },
      { id: 'd0', date: '2026-10-20', round: '서류', outcome: 'pass', note: '', questions: [{ text: '자기소개 해 주세요.', felt: 'good' }] },
    ],
  });
  const carry = questionsToCarry(g, 'now');
  assert.deepEqual(carry.map((q) => q.text), ['갈등 경험', '자기소개 해 주세요']);
  assert.equal(carry[0].company, '토스');
  const merged = addQueued([{ ...carry[0] }], carry);
  assert.equal(merged.length, 2);
});

test('다음 연습에 넣은 질문은 이미 답했으면 빼고 모의면접 질문이 된다', () => {
  const g = goal({ queuedQuestions: [
    { text: '갈등을 해결한 경험을 말해 주세요', from: 'carried', company: '당근', fromGoalId: 'g9', round: '1차 면접', addedAt: 'now' },
    { text: '입사하면 처음 무엇을 하고 싶나요', from: 'carried', company: '당근', fromGoalId: 'g9', round: '1차 면접', addedAt: 'now' },
  ] });
  const qs = queuedPracticeQuestions(g, sessions);
  assert.deepEqual(qs.map((q) => q.text), ['입사하면 처음 무엇을 하고 싶나요']);
  assert.equal(qs[0].basis, '당근 면접에서 실제로 받은 질문이에요');
});

test('말하기 지표: 첫 연습보다 나아졌을 때만 남긴다', () => {
  const a = session('a', '2026-11-01T00:00:00Z', [answer('q', 'x', '말', { fillerPerMin: 4.2, delivery: 60 })]);
  const b = session('b', '2026-11-04T00:00:00Z', [answer('q', 'x', '말', { fillerPerMin: 1.8, delivery: 60 })]);
  assert.deepEqual(speakingGain('g1', [b, a]), { key: 'fillers', before: 4.2, after: 1.8 });
  const c = session('c', '2026-11-04T00:00:00Z', [answer('q', 'x', '말', { fillerPerMin: 5, delivery: 75 })]);
  assert.deepEqual(speakingGain('g1', [a, c]), { key: 'delivery', before: 60, after: 75 });
  const d = session('d', '2026-11-04T00:00:00Z', [answer('q', 'x', '말', { fillerPerMin: 5, delivery: 50 })]);
  assert.equal(speakingGain('g1', [a, d]), null);
  assert.equal(speakingGain('g1', [a]), null);
});

test('떨어진 지원에서 남은 것을 기록으로 센다', () => {
  const g = goal({
    debriefs: [{ id: 'd1', date: '2026-11-05', round: '1차 면접', outcome: 'fail', note: '', questions: [{ text: '자기소개 해 주세요', felt: 'good' }, { text: '5년 뒤 모습은 어떤가요?', felt: 'meh' }] }],
  });
  const quests = [{ goalId: 'g1', status: 'done' }, { goalId: 'g1', status: 'active' }, { goalId: 'g2', status: 'done' }] as unknown as Quest[];
  const left = rejectLeftovers(g, sessions, quests);
  assert.equal(left.received, 2);
  assert.equal(left.stuck, 1);
  assert.equal(left.questsDone, 1);
  assert.equal(left.practiced, 1);
  assert.equal(left.retryOne, '5년 뒤 모습은 어떤가요?');
});

test('질문을 가져갈 목표: 보관했거나 떨어진 목표는 뺀다', () => {
  const list = carryTargets(
    [
      goal(),
      goal({ id: 'g2', company: '당근' }),
      goal({ id: 'g3', archivedAt: 'x' }),
      goal({ id: 'g4', debriefs: [{ id: 'd', date: '2026-11-01', round: '1차 면접', outcome: 'fail', note: '', questions: [] }] }),
      goal({ id: 'g5', application: { status: 'applied', at: 'x', result: 'fail' } }),
    ],
    'g1',
  );
  assert.deepEqual(list.map((g) => g.id), ['g2']);
});
