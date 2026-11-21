import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyNotifyPrefs, currentTaskStep, localDay, planReminders, taskReminders, taskSteps, todayTasks, type Goal, type GoalEvent } from '../src/index.ts';

const ev = (patch: Partial<GoalEvent> = {}): GoalEvent => ({ id: 'e1', kind: '과제 제출', date: '2026-10-22', task: { start: '2026-10-20' }, ...patch });
const goal = (e: GoalEvent): Goal => ({ id: 'g', company: '토스', role: '프로덕트 디자이너', postingText: '', extraNotes: '', interviewDate: '', createdAt: '', schedule: [e] });
const mon = new Date(2026, 9, 20, 8, 0);
const dayOf = (iso: string) => localDay(new Date(iso));

test('사흘짜리 과제: 1일차 끝, 2일차 아침, 마감 날 세 번', () => {
  const s = taskSteps(ev({ time: '18:00' }), mon);
  assert.deepEqual(
    s.map((x) => [x.key, x.date, x.time]),
    [
      ['problem', '2026-10-20', '21:00'],
      ['link', '2026-10-21', '09:00'],
      ['parts', '2026-10-22', '16:00'],
    ],
  );
  assert.deepEqual(
    s.map((x) => x.due),
    [true, false, false],
  );
});

test('적은 체크포인트는 끝난 것으로, 부분 확인은 못 이은 부분이 없을 때만', () => {
  const open = taskSteps(ev({ task: { start: '2026-10-20', problem: '처음 온 사람이 길을 잃는다', parts: [{ id: 'p', name: '홈', solves: '' }], checkedAt: 'x' } }), mon);
  assert.equal(open[0].done, true);
  assert.equal(open[2].done, false);
  const ok = taskSteps(ev({ task: { start: '2026-10-20', parts: [{ id: 'p', name: '홈', solves: '첫 행동을 하나로' }], checkedAt: 'x' } }), mon);
  assert.equal(ok[2].done, true);
});

test('알림은 하루 한 번: 이틀짜리 과제는 마감 날 확인만 남긴다', () => {
  const r = taskReminders('토스', ev({ date: '2026-10-21' }), '/#/goal/g/interview', mon);
  const days = r.map((x) => dayOf(x.at));
  assert.equal(new Set(days).size, days.length);
  assert.deepEqual(
    r.map((x) => x.id),
    ['task-problem-e1', 'task-parts-e1'],
  );
});

test('적어 둔 체크포인트는 알리지 않는다', () => {
  const r = taskReminders('토스', ev({ task: { start: '2026-10-20', problem: '한 문장', link: '한 줄' } }), '/u', mon);
  assert.deepEqual(
    r.map((x) => x.id),
    ['task-parts-e1'],
  );
});

test('체크포인트를 켠 과제는 전날 밤과 직전 알림 대신 체크포인트만, 하루 한 번', () => {
  const plan = planReminders([goal(ev({ time: '18:00' }))], {}, mon);
  assert.deepEqual(
    plan.map((x) => x.id),
    ['task-problem-e1', 'task-link-e1', 'task-parts-e1'],
  );
  const days = plan.map((x) => dayOf(x.at));
  assert.equal(new Set(days).size, days.length);
  assert.ok(plan.every((x) => x.url === '/#/goal/g/interview'));
  // 체크포인트를 켜지 않은 과제는 예전처럼 전날 밤과 직전
  const off = planReminders([goal(ev({ task: undefined, time: '18:00' }))], {}, mon);
  assert.deepEqual(off.map((x) => x.id).sort(), ['ev-eve-e1', 'ev-warm-e1']);
});

test('티 안 나게 알리기를 켜면 회사와 과제 말이 빠진다', () => {
  const plan = applyNotifyPrefs(planReminders([goal(ev())], {}, mon), { discreet: true }, mon);
  assert.equal(plan.length, 3);
  assert.ok(plan.every((x) => !/토스|과제|문제/.test(x.title + x.body)));
});

test('오늘 할 일: 그날 할 체크포인트가 맨 위에', () => {
  const tue = new Date(2026, 9, 21, 10, 0);
  assert.equal(currentTaskStep(ev(), tue)?.key, 'link');
  const tasks = todayTasks({ goals: [goal(ev())], cards: [], quests: [], sessions: [], weakness: {} as never, today: tue });
  assert.match(tasks[0].title, /토스 과제 2일차 아침/);
  assert.equal(tasks[0].href, '#/goal/g/interview');
  // 마감이 지나면 없다
  assert.equal(currentTaskStep(ev(), new Date(2026, 9, 23, 10, 0)), null);
});
