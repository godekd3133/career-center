// 한국 시간으로 고정해서 오전 0~9시(UTC로는 전날)에도 날짜가 맞는지 본다.
// 이 파일은 따로 프로세스로 돌아서 다른 테스트의 시간대에 영향을 주지 않는다.
process.env.TZ = 'Asia/Seoul';

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, ddayPlan, localDay, planReminders, todayTasks } from '../src/index.ts';

const goal = { id: 'g', company: 'A', role: 'B', postingText: '', extraNotes: '', interviewDate: '2026-10-17', createdAt: '' };
// 10월 16일 한국 시간 07시(UTC 15일 22시), 10시, 23시
const times = ['2026-10-16T07:00:00+09:00', '2026-10-16T10:00:00+09:00', '2026-10-16T23:00:00+09:00'];

test('시간대가 한국으로 잡혔다', () => {
  assert.equal(new Date('2026-10-16T07:00:00+09:00').getHours(), 7);
});

test('localDay: 한국 아침에도 오늘 날짜', () => {
  for (const t of times) assert.equal(localDay(new Date(t)), '2026-10-16', t);
  assert.equal(localDay('2026-10-15T22:00:00Z'), '2026-10-16', 'ISO 문자열도 기기 날짜로');
});

test('daysUntil: 하루 중 언제 봐도 내일 면접은 1일 남음', () => {
  for (const t of times) assert.equal(daysUntil('2026-10-17', new Date(t)), 1, t);
  assert.equal(daysUntil('2026-10-16', new Date(times[0])), 0);
  assert.equal(daysUntil('2026-10-15', new Date(times[2])), -1);
});

test('ddayPlan: 하루 중 언제 봐도 남은 날이 같다', () => {
  for (const t of times) assert.equal(ddayPlan(goal, [], new Date(t))!.daysLeft, 1, t);
});

test('ddayPlan: 한국 아침에 한 워밍업도 오늘 한 것으로 본다', () => {
  const today = { ...goal, interviewDate: '2026-10-16' };
  const warm = { id: 's', goalId: 'g', createdAt: '2026-10-15T22:30:00Z', target: {}, questions: [{ id: 'w1' }], answers: [{}] } as never;
  const plan = ddayPlan(today, [warm], new Date(times[1]))!;
  assert.equal(plan.daysLeft, 0);
  assert.equal(plan.steps.find((s) => s.offset === 0)?.done, true);
});

test('planReminders: 한국 아침 7시에도 오늘 연습 알림을 오늘 날짜로 잡는다', () => {
  const r = planReminders([], { dailyTime: '08:00' }, new Date(times[0]));
  const ids = r.map((x) => x.id);
  assert.equal(ids[0], 'daily-2026-10-16');
  assert.equal(new Date(r[0].at).getHours(), 8);
  assert.ok(!ids.includes('daily-2026-10-15'));
  assert.ok(ids.includes('daily-2026-10-22'), '일주일 뒤 아침까지 일곱 번');
  assert.equal(ids.length, 7);
});

test('todayTasks: D-day 할 일은 날짜와 D-n 없는 단계 이름을 함께 준다', (t) => {
  for (const at of times) {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(at) });
    const [first] = todayTasks({ goals: [goal], cards: [], quests: [], sessions: [], weakness: {} });
    assert.equal(first.kind, 'dday', at);
    assert.ok(first.title.startsWith('D-1 '), `${at}: ${first.title}`);
    assert.equal(first.date, '2026-10-17');
    assert.ok(first.step && !first.step.includes('D-'));
    t.mock.timers.reset();
  }
});

test('todayTasks: 면접 날 아침 7시면 복기를 권한다', () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-17T07:00:00+09:00') });
  try {
    assert.ok(todayTasks({ goals: [goal], cards: [], quests: [], sessions: [], weakness: {} }).some((x) => x.kind === 'debrief'));
  } finally {
    mock.timers.reset();
  }
});
