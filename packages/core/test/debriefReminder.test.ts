import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debriefHref, debriefReminderAt, planReminders, type Goal } from '../src/index.ts';

const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

test('면접 날 복기 알림 시각: 시작 시각을 알면 2시간 30분 뒤, 모르면 저녁 7시', () => {
  assert.equal(hm(debriefReminderAt('2026-10-21', '14:00')), '16:30');
  assert.equal(hm(debriefReminderAt('2026-10-21', '10:30')), '13:00');
  assert.equal(hm(debriefReminderAt('2026-10-21')), '19:00');
  assert.equal(hm(debriefReminderAt('2026-10-21', '')), '19:00');
  // 늦게 시작한 면접은 밤 10시를 넘기지 않되, 시작 1시간 뒤보다는 늦게
  assert.equal(hm(debriefReminderAt('2026-10-21', '20:00')), '22:00');
  assert.equal(hm(debriefReminderAt('2026-10-21', '21:30')), '22:30');
  assert.equal(debriefReminderAt('2026-10-21', '14:00').getDate(), 21);
});

const goal = (o: Partial<Goal> = {}): Goal => ({ id: 'g', company: '토스', role: '', postingText: '', extraNotes: '', interviewDate: '2026-10-21', createdAt: '', ...o }) as Goal;

test('복기 알림: 면접 날 한 번, 누르면 받은 질문 적기로 바로', () => {
  const now = new Date('2026-10-19T09:00:00');
  const r = planReminders([goal({ interviewTime: '14:00' })], {}, now).filter((x) => x.id.startsWith('debrief'));
  assert.equal(r.length, 1);
  assert.equal(hm(new Date(r[0].at)), '16:30');
  assert.equal(r[0].url, `/${debriefHref('g')}`);
  assert.equal(r[0].url, '/#/goal/g/interview/debrief');
  assert.match(r[0].body, /질문/);
});

test('복기 알림: 전형 일정의 면접도 그날 저녁에, 이미 복기했으면 보내지 않는다', () => {
  const now = new Date('2026-10-19T09:00:00');
  const g = goal({
    schedule: [
      { id: 'e1', kind: '2차 면접', date: '2026-10-28' },
      { id: 'e2', kind: '인적성 검사', date: '2026-10-24' },
      { id: 'e3', kind: '1차 면접', date: '2026-10-21', time: '10:00' },
    ],
  });
  const ids = planReminders([g], {}, now).filter((x) => x.id.startsWith('debrief')).map((x) => x.id);
  // 목표 면접 날짜와 같은 날 일정(e3)은 겹치지 않게 한 번만, 인적성은 복기 알림이 없다
  assert.deepEqual(ids.sort(), ['debrief-ev-e1', 'debrief-g']);
  const done = goal({ debriefs: [{ id: 'd', date: '2026-10-21', round: '1차 면접', outcome: 'waiting', note: '', questions: [] }] });
  assert.equal(planReminders([done], {}, now).filter((x) => x.id.startsWith('debrief')).length, 0);
});

test('복기 미리 채우기: 오늘까지 본 면접 중 가장 최근 날짜와 전형', async () => {
  const { recentInterviewFor } = await import('../src/index.ts');
  const g = goal({ interviewDate: '2026-10-21', interviewRound: '1차 면접', schedule: [{ id: 'e', kind: '최종 면접', date: '2026-10-25' }] });
  assert.deepEqual(recentInterviewFor(g, '2026-10-21'), { date: '2026-10-21', round: '1차 면접' });
  assert.deepEqual(recentInterviewFor(g, '2026-10-26'), { date: '2026-10-25', round: '임원 면접' });
  assert.deepEqual(recentInterviewFor(g, '2026-10-20'), { date: '2026-10-20', round: '1차 면접' });
});
