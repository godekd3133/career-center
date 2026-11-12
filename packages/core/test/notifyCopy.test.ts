import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_COPY, dailyCopy, deadlineCopy, jobDigestCopy, newJobsCopy, planReminders } from '../src/index.ts';

test('알림 문구: 같은 알림은 다시 예약해도 같은 말, 알림마다는 여러 말', () => {
  assert.deepEqual(deadlineCopy('토스', 1, 'doc1-a'), deadlineCopy('토스', 1, 'doc1-a'));
  const titles = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => deadlineCopy('토스', 1, `doc1-${id}`).title));
  assert.ok(titles.size > 1, '목표가 여럿이면 문구가 섞인다');
  for (const t of titles) assert.match(t, /토스/);
});

test('매일 연습 알림: 요일마다 다른 말', () => {
  assert.equal(new Set(DAILY_COPY.map((c) => c.title)).size, 7);
  assert.equal(dailyCopy(new Date(2026, 9, 23)).title, DAILY_COPY[5].title, '금요일');
  const r = planReminders([], { dailyTime: '08:00', dailyDays: 3 }, new Date(2026, 9, 18, 7));
  assert.equal(new Set(r.map((x) => x.title)).size, 3);
});

test('공고 알림: 회사 이름 정리, 받침에 맞는 조사, 새 공고가 없으면 아침 알림도 없다', () => {
  const jobs = [
    { company: '(주)카카오', role: '웹 프론트엔드 개발자', isNew: true },
    { company: '토스', role: 'Frontend Engineer', isNew: false },
  ];
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const c = jobDigestCopy(jobs, seed)!;
    assert.doesNotMatch(c.title + c.body, /\(주\)|개발자이에요|개발자이 /);
    assert.doesNotMatch(c.title + c.body, /토스/, '새 공고만 알린다');
    const n = newJobsCopy([jobs[0], jobs[1]], seed);
    assert.match(n.title + n.body, /카카오/);
  }
  assert.equal(jobDigestCopy([{ ...jobs[0], isNew: false }], 'a'), null);
});
