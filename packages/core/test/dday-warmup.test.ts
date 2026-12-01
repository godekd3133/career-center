import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ddayPlan, isWarmupSession, localDay, recommendMock, todayTasks, type Goal, type InterviewSession } from '../src/index.ts';

const goal = { id: 'g', company: '토스', role: '마케팅', postingText: '', extraNotes: '', interviewDate: '2026-10-16' } as Goal;
const morning = new Date(2026, 9, 16, 8, 0);
const warmup = (plan: ReturnType<typeof ddayPlan>) => plan!.steps.find((s) => s.action === 'warmup')!;
const session = (firstId: string, createdAt: string, n = 3): InterviewSession =>
  ({ id: firstId, goalId: 'g', createdAt, target: {}, questions: Array.from({ length: n }, (_, i) => ({ id: i ? `${firstId[0]}${i + 1}` : firstId })), answers: [{}] }) as never;

test('isWarmupSession: 아침 10분(m1)과 옛 워밍업(w1)', () => {
  assert.ok(isWarmupSession(session('m1', '')));
  assert.ok(isWarmupSession(session('w1', '')));
  assert.ok(!isWarmupSession(session('q1', '')));
  assert.ok(!isWarmupSession({ questions: [] }));
});

test('ddayPlan: 아침 10분을 끝낸 날을 넘겨 주면 당일 워밍업이 끝난 것으로 본다', () => {
  assert.equal(warmup(ddayPlan(goal, [], morning)).done, false);
  assert.equal(warmup(ddayPlan(goal, [], morning, { warmupDone: [localDay(morning)] })).done, true, '날짜');
  assert.equal(warmup(ddayPlan(goal, [], morning, { warmupDone: [morning.toISOString()] })).done, true, '시각');
  assert.equal(warmup(ddayPlan(goal, [], morning, { warmupDone: ['2026-10-15'] })).done, false, '전날 한 것은 아니다');
  assert.equal(warmup(ddayPlan(goal, [], morning, { warmupDone: ['', 'x'] })).done, false, '이상한 값은 무시');
});

test('ddayPlan: 오늘 m1부터 물은 면접 기록이 있어도 워밍업이 끝난 것으로 본다', () => {
  assert.equal(warmup(ddayPlan(goal, [session('m1', morning.toISOString())], morning)).done, true);
  assert.equal(warmup(ddayPlan(goal, [session('q1', morning.toISOString())], morning)).done, false);
});

test('recommendMock: 당일 워밍업은 모의면접 횟수에 넣지 않는다', () => {
  const later = { ...goal, interviewDate: '2026-12-01' };
  assert.equal(recommendMock(later, [session('m1', morning.toISOString())], morning).style, 'warm');
  assert.equal(recommendMock(later, [session('q1', morning.toISOString())], morning).style, 'deep');
});

test('todayTasks: 아침 10분을 끝낸 날을 넘기면 당일 워밍업을 다시 권하지 않는다', () => {
  const base = { goals: [goal], cards: [], quests: [], sessions: [], weakness: {}, today: morning };
  const warm = (x: ReturnType<typeof todayTasks>) => x.some((t) => t.kind === 'dday' && t.href === '#/morning/g');
  assert.ok(warm(todayTasks(base)));
  assert.ok(!warm(todayTasks({ ...base, warmupDone: { g: [localDay(morning)] } })));
  assert.ok(warm(todayTasks({ ...base, warmupDone: { other: [localDay(morning)] } })), '다른 목표의 기록은 상관없다');
});
