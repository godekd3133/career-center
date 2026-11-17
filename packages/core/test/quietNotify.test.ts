import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyNotifyPrefs, deferForQuiet, discreetCopy, isQuietAt, notifyPrefsFrom, planReminders, weeklySlot, type Goal, type QuietWindow, type ReminderPlan } from '../src/index.ts';

const hm = (d: Date | null) => (d ? `${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : null);
const WORK: QuietWindow = { start: '09:00', end: '19:00' };
const EVE: QuietWindow = { start: '19:00', end: '22:00' };
// 2026-10-21은 수요일, 10-24는 토요일
const wed = (h: number, m = 0) => new Date(2026, 9, 21, h, m);

test('막힌 시간에 잡힌 알림은 구간이 끝난 직후로', () => {
  assert.equal(hm(deferForQuiet(wed(12, 30), [WORK])), '21 19:00');
  assert.equal(hm(deferForQuiet(wed(8, 0), [WORK])), '21 08:00');
  // 근무 시간과 저녁 약속 시간을 둘 다 막으면 밤 10시
  assert.equal(hm(deferForQuiet(wed(16, 30), [WORK, EVE])), '21 22:00');
  assert.equal(hm(deferForQuiet(wed(19, 0), [WORK, EVE])), '21 22:00');
  // 구간 끝 시각은 막지 않는다
  assert.equal(hm(deferForQuiet(wed(22, 0), [WORK, EVE])), '21 22:00');
});

test('미룬 시각이 밤 11시를 넘으면 다음 날 아침 8시로', () => {
  assert.equal(hm(deferForQuiet(wed(20, 0), [{ start: '19:00', end: '23:30' }])), '22 08:00');
  // 자정을 넘는 구간
  assert.equal(hm(deferForQuiet(wed(23, 30), [{ start: '22:00', end: '07:00', weekends: true }])), '22 08:00');
  assert.equal(hm(deferForQuiet(new Date(2026, 9, 22, 6, 0), [{ start: '22:00', end: '07:00', weekends: true }])), '22 08:00');
});

test('주말은 기본으로 막지 않고, 켜면 주말도 막는다', () => {
  const sat = new Date(2026, 9, 24, 12, 0);
  assert.equal(hm(deferForQuiet(sat, [WORK])), '24 12:00');
  assert.equal(hm(deferForQuiet(sat, [{ ...WORK, weekends: true }])), '24 19:00');
  assert.equal(isQuietAt(sat, [WORK]), false);
  assert.equal(isQuietAt(wed(10), [WORK]), true);
  assert.equal(isQuietAt(wed(10), []), false);
});

test('마감 당일이나 면접 직전처럼 늦으면 소용없는 알림은 구간 시작 전으로 앞당긴다', () => {
  const now = wed(7, 0);
  // 14시 면접 90분 전 워밍업: 19시로 미루면 늦으니 8시 45분에
  assert.equal(hm(deferForQuiet(wed(12, 30), [WORK], { latest: wed(13, 50), now })), '21 08:45');
  // 이미 그 시각이 지났으면 보내지 않는다
  assert.equal(deferForQuiet(wed(12, 30), [WORK], { latest: wed(13, 50), now: wed(10, 0) }), null);
});

test('서버는 사용자 기기 시차로 셈한다 (한국 시각 -540)', () => {
  // UTC 01:00 = 한국 10:00 (수요일)
  assert.equal(isQuietAt(new Date(Date.UTC(2026, 9, 21, 1, 0)), [WORK], -540), true);
  assert.equal(isQuietAt(new Date(Date.UTC(2026, 9, 21, 12, 0)), [WORK], -540), false);
});

test('티 안 나는 문구에는 회사, 면접, 취업, 서류 같은 말이 없다', () => {
  for (const seed of ['a', 'debrief-g1', 'doc0-g2', 'daily-2026-10-21', 'new-jobs', 'x9']) {
    const c = discreetCopy(seed);
    assert.doesNotMatch(`${c.title} ${c.body}`, /회사|면접|취업|서류|공고|지원|마감|이직|채용|커리어|질문|·/);
    assert.deepEqual(discreetCopy(seed), c);
  }
});

const goal = (over: Partial<Goal> = {}): Goal =>
  ({ id: 'g1', company: '토스', role: 'PM', createdAt: '2026-10-01T00:00:00.000Z', interviewDate: '2026-10-21', interviewTime: '14:00', ...over }) as Goal;

test('설정을 켜면 모든 알림 문구가 바뀌고, 누르면 가는 화면은 그대로', () => {
  const now = new Date(2026, 9, 19, 9);
  const base = planReminders([goal()], { dailyTime: '20:00', dailyDays: 3 }, now);
  const out = applyNotifyPrefs(base, notifyPrefsFrom({ notifyDiscreet: true }), now);
  assert.ok(out.length > 0);
  for (const r of out) {
    assert.doesNotMatch(`${r.title} ${r.body}`, /토스|면접|서류|공고/);
    assert.equal(r.url, base.find((b) => b.id === r.id)!.url);
    assert.equal('latest' in r, false);
  }
  // 끄면 그대로 (latest만 빠진다)
  const plain = applyNotifyPrefs(base, notifyPrefsFrom({}), now);
  assert.deepEqual(plain.map((r) => r.title), base.map((r) => r.title));
});

test('면접 날 저녁 복기 알림도 저녁 약속 시간을 피한다', () => {
  const now = new Date(2026, 9, 19, 9);
  const prefs = notifyPrefsFrom({ quietWork: { start: '09:00', end: '19:00' }, quietEvening: { start: '19:00', end: '22:00' } });
  const out = applyNotifyPrefs(planReminders([goal()], {}, now), prefs, now);
  const debrief = out.find((r) => r.id === 'debrief-g1')!;
  assert.equal(hm(new Date(debrief.at)), '21 22:00');
  // 14시 면접 워밍업(12:30)은 근무 시간이 시작하기 전으로
  assert.equal(hm(new Date(out.find((r) => r.id === 'warm-g1')!.at)), '21 08:45');
  // 전날 밤 21시 알림은 22시로
  assert.equal(hm(new Date(out.find((r) => r.id === 'eve-g1')!.at)), '20 22:00');
});

test('티 안 나게 알리기에선 같은 시각으로 몰린 알림을 하나로', () => {
  const now = new Date(2026, 9, 20, 7);
  const r = (id: string, h: number): ReminderPlan => ({ id, at: wed(h).toISOString(), title: id, body: '', url: `/#/${id}` });
  const prefs = notifyPrefsFrom({ notifyDiscreet: true, quietWork: { start: '09:00', end: '19:00' } });
  const out = applyNotifyPrefs([r('a', 10), r('b', 15), r('c', 20)], prefs, now);
  assert.deepEqual(out.map((x) => x.id), ['a', 'c']);
});

test('매주 되풀이 알림도 막힌 시간을 피한다', () => {
  const prefs = notifyPrefsFrom({ quietWork: { start: '09:00', end: '19:00' }, quietEvening: { start: '19:00', end: '22:00' } });
  // 수요일 20시 연습 알림은 22시로, 토요일은 그대로
  assert.deepEqual(weeklySlot(3, '20:00', prefs), { weekday: 3, hour: 22, minute: 0 });
  assert.deepEqual(weeklySlot(6, '20:00', prefs), { weekday: 6, hour: 20, minute: 0 });
  assert.deepEqual(weeklySlot(3, '20:00', {}), { weekday: 3, hour: 20, minute: 0 });
});

test('설정 값에서 알림 설정 만들기', () => {
  assert.deepEqual(notifyPrefsFrom({}), {});
  assert.deepEqual(notifyPrefsFrom({ quietWork: { start: '09:00', end: '19:00' }, quietEvening: null, quietWeekends: true }, -540), { quiet: [{ start: '09:00', end: '19:00', weekends: true }], tzOffset: -540 });
  // 잘못된 시각은 버린다
  assert.deepEqual(notifyPrefsFrom({ quietWork: { start: '', end: '19:00' } }), {});
});
