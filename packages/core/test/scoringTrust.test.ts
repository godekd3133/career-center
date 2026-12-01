import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyQuestion,
  dailyQuestions,
  dueReviews,
  MIN_WEAKNESS_SEEN,
  nextInterviewDay,
  reviewParams,
  reviewState,
  topWeaknesses,
  weaknessQuestion,
  weaknessStanding,
  wilsonLower,
  type AnswerRecord,
  type Goal,
  type InterviewSession,
  type WeaknessItem,
} from '../src/index.ts';

// ───────── 약점 지도: 본 수를 따진 점수 ─────────

const item = (key: string, hits: boolean[], extra: Partial<WeaknessItem> = {}): WeaknessItem => ({
  key,
  kind: 'speech',
  label: key,
  severity: hits.length ? Math.round((hits.filter(Boolean).length / hits.length) * 100) : 0,
  hits: hits.filter(Boolean).length,
  seen: hits.length,
  lastSeen: '2026-11-20T00:00:00Z',
  history: hits.map((hit, i) => ({ at: `2026-11-${String(10 + i).padStart(2, '0')}T00:00:00Z`, hit })),
  ...extra,
});

test('Wilson 아래 끝: 본 수가 적으면 낮게, 많이 볼수록 걸린 비율에 다가간다', () => {
  assert.equal(wilsonLower(0, 0), 0);
  assert.equal(Math.round(wilsonLower(1, 1) * 100), 50, '1번 중 1번은 100이 아니라 50');
  assert.equal(Math.round(wilsonLower(3, 3) * 100), 75);
  assert.equal(Math.round(wilsonLower(8, 8) * 100), 89);
  assert.equal(Math.round(wilsonLower(2, 3) * 100), 39);
  assert.equal(Math.round(wilsonLower(1, 3) * 100), 14);
  assert.ok(wilsonLower(16, 20) > wilsonLower(4, 5), '같은 80%라도 많이 본 쪽이 높다');
});

test('약점 지도: 3번 아래로 본 약점은 상위 약점에 넣지 않고 "아직 더 봐야 해요"로 둔다', () => {
  assert.equal(MIN_WEAKNESS_SEEN, 3);
  const once = item('speech:filler', [true]);
  const twice = item('speech:hedge', [true, true]);
  const often = item('speech:pause', [true, true, false, true]);
  assert.deepEqual(weaknessStanding(once), { seen: 1, hits: 1, score: 50, settled: false });
  assert.equal(weaknessStanding(twice).settled, false);
  assert.equal(weaknessStanding(often).settled, true);
  const top = topWeaknesses({ [once.key]: once, [twice.key]: twice, [often.key]: often }, 3);
  assert.deepEqual(
    top.map((w) => w.key),
    ['speech:pause'],
  );
  // 곧바로 다시 답한 관측(retry)은 본 수에 넣지 않는다
  const retried = item('speech:short', [true, true], { history: [{ at: 'a', hit: true }, { at: 'b', hit: true, retry: true }, { at: 'c', hit: true }] });
  assert.equal(weaknessStanding(retried).seen, 2);
  // 예전 기록처럼 history가 비면 hits, seen으로 센다
  assert.equal(weaknessStanding({ hits: 3, seen: 4, history: [] }).settled, true);
});

test('약점 지도: 같은 비율이면 많이 본 약점이 먼저, 비율이 낮으면 올리지 않는다', () => {
  const few = item('a', [true, true, false]);
  const many = item('b', [true, true, false, true, true, false]);
  const rare = item('c', [true, false, false, false, false]);
  assert.deepEqual(
    topWeaknesses({ a: few, b: many, c: rare }).map((w) => w.key),
    ['b', 'a'],
  );
});

// ───────── 상황 판단 약점의 연습 질문 ─────────

test('판단 기준 약점으로 만든 연습 질문은 상황 판단 질문으로 낸다', () => {
  const q = weaknessQuestion({ key: 'content:criteria', label: '무엇을 보고 정하는지 말하지 않음' }, [], new Date(2026, 10, 20, 9));
  assert.match(q.text, /먼저 하겠어요|줄이겠어요/);
  assert.equal(q.category, 'situation');
  assert.equal(weaknessQuestion({ key: 'speech:filler', label: 'x' }).category, 'experience');
});

// ───────── 간격 반복 ─────────

const at = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString();

test('간격 반복 설정: 면접까지 남은 날로 최대 간격을 정하고, 가까울수록 더 잘 기억하게', () => {
  assert.deepEqual(reviewParams(null), { maximum_interval: 36500, request_retention: 0.9 });
  assert.deepEqual(reviewParams(-1), { maximum_interval: 36500, request_retention: 0.9 }, '지난 면접은 기본값');
  assert.deepEqual(reviewParams(20), { maximum_interval: 19, request_retention: 0.9 });
  assert.deepEqual(reviewParams(6), { maximum_interval: 5, request_retention: 0.93 });
  assert.deepEqual(reviewParams(2), { maximum_interval: 1, request_retention: 0.95 });
  assert.deepEqual(reviewParams(0), { maximum_interval: 1, request_retention: 0.95 });
});

test('간격 반복: 면접 날이 있으면 다음 차례가 면접 전날을 넘지 않는다', () => {
  const tries = [
    { at: at('2026-11-01'), score: 40 },
    { at: at('2026-11-02'), score: 90 },
    { at: at('2026-11-05'), score: 90 },
  ];
  const free = reviewState(tries, { now: new Date(`2026-11-05T12:00:00`) })!;
  assert.ok(free.dueDay > '2026-11-09', `면접이 없으면 길게 둔다 (${free.dueDay})`);
  const tight = reviewState(tries, { interviewDay: '2026-11-09', now: new Date(`2026-11-05T12:00:00`) })!;
  assert.ok(tight.dueDay <= '2026-11-08', `면접 전날까지 (${tight.dueDay})`);
  assert.ok(tight.retrievability > 0 && tight.retrievability <= 1);
});

test('간격 반복: 기억이 덜 남은 질문일수록 retrievability가 낮다', () => {
  const now = new Date('2026-11-20T12:00:00');
  const old = reviewState([{ at: at('2026-11-01'), score: 40 }], { now })!;
  const fresh = reviewState([{ at: at('2026-11-19'), score: 40 }], { now })!;
  assert.ok(old.retrievability < fresh.retrievability);
});

// ───────── 오늘의 3분 면접 ─────────

const question = (id: string, text: string) => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null }) as AnswerRecord['question'];
const ans = (q: AnswerRecord['question'], feedback: object | undefined, answeredAt?: string, delivery = 40): AnswerRecord =>
  ({ questionId: q.id, question: q, transcript: '저는 고객 문의를 정리해서 처리 시간을 줄였습니다', rawTranscript: '', segments: [], pauses: [], durationMs: 60_000, metrics: { deliveryScore: delivery, measured: true, wordsMeasured: true, lang: 'ko' }, feedback, ...(answeredAt ? { answeredAt } : {}) }) as unknown as AnswerRecord;
const sess = (id: string, createdAt: string, answers: AnswerRecord[], goalId?: string): InterviewSession =>
  ({ id, createdAt, provider: 'demo', target: {}, questions: answers.map((a) => a.question), answers, status: 'completed', ...(goalId ? { goalId, kind: 'goal' } : {}) }) as unknown as InterviewSession;
const goalOn = (id: string, interviewDate: string) => ({ id, company: '온기제과', interviewDate }) as unknown as Goal;

test('3분 면접: 내용 점수가 없는 답은 전달력 점수로 대신 매기지 않고 뺀다', () => {
  const q = question('q1', '팀에서 갈등을 해결한 경험을 말해 주세요');
  // 평가가 없는 답 (전달력 40점). 예전에는 이걸로 아쉬웠던 질문이 됐다
  const s = [sess('s1', '2026-11-10T01:00:00Z', [ans(q, undefined)])];
  assert.notEqual(dailyQuestion(s, {}, new Date(2026, 10, 12, 9)).reason, '전에 아쉬웠던 질문을 다시 풀어 봐요');
  // "이 평가 틀렸어요"를 누른 평가도 뺀다
  const disputed = [sess('s1', '2026-11-10T01:00:00Z', [{ ...ans(q, { contentScore: 30 }), feedbackDisputed: 'wrong' } as AnswerRecord])];
  assert.equal(dueReviews(disputed, new Date(2026, 10, 12, 9)).length, 0);
  // 내용 점수가 있으면 다시 묻는다
  const scored = [sess('s1', '2026-11-10T01:00:00Z', [ans(q, { contentScore: 30 })])];
  assert.equal(dailyQuestion(scored, {}, new Date(2026, 10, 12, 9)).reason, '전에 아쉬웠던 질문을 다시 풀어 봐요');
});

test('3분 면접: 차례는 면접 시작 시각이 아니라 답한 시각으로 센다', () => {
  const q = question('q1', '팀에서 갈등을 해결한 경험을 말해 주세요');
  // 밤 11시 50분에 시작한 면접에서 다음 날 0시 10분에 답했다
  const started = new Date(2026, 10, 10, 23, 50).toISOString();
  const answered = new Date(2026, 10, 11, 0, 10).toISOString();
  const s = [sess('s1', started, [ans(q, { contentScore: 30 }, answered)])];
  assert.equal(dueReviews(s, new Date(2026, 10, 11, 9)).length, 0, '답한 날(11일)에는 다시 묻지 않는다');
  assert.equal(dueReviews(s, new Date(2026, 10, 12, 9)).length, 1, '다음 날 묻는다');
});

test('3분 면접: 면접이 3일 안이면 차례가 된 질문을 최대 3개, 기억이 덜 남은 것부터', () => {
  const texts = ['팀에서 갈등을 해결한 경험을 말해 주세요', '가장 크게 실패한 경험을 말해 주세요', '고객 불만을 해결한 경험을 말해 주세요', '처음 보는 일을 빨리 익힌 경험을 말해 주세요'];
  const days = ['2026-11-01', '2026-11-05', '2026-11-08', '2026-11-09'];
  const sessions = texts.map((t, i) => sess(`s${i}`, `${days[i]}T01:00:00Z`, [ans(question(`q${i}`, t), { contentScore: 30 })], 'g'));
  const today = new Date(2026, 10, 12, 9);
  assert.equal(nextInterviewDay([goalOn('g', '2026-11-14')], today), '2026-11-14');
  assert.equal(nextInterviewDay([goalOn('g', '2026-11-10')], today), null, '지난 면접은 보지 않는다');
  const burst = dailyQuestions(sessions, {}, today, [goalOn('g', '2026-11-14')]);
  assert.equal(burst.questions.length, 3);
  assert.equal(burst.questions[0].text, texts[0], '가장 오래전에 답한(기억이 덜 남은) 질문부터');
  assert.deepEqual(
    burst.questions.map((q) => q.id),
    ['daily', 'daily-2', 'daily-3'],
  );
  assert.match(burst.reason, /3개/);
  // 면접이 멀면 하루 한 문제
  const calm = dailyQuestions(sessions, {}, today, [goalOn('g', '2026-12-20')]);
  assert.equal(calm.questions.length, 1);
  assert.equal(calm.questions[0].id, 'daily');
});
