// 기기 시간대가 한국이 아닐 때도 날짜 계산이 기기 날짜를 따르는지. 테스트 파일마다 따로 돌아서 시간대를 바꿔도 다른 파일에 번지지 않는다
process.env.TZ = 'America/New_York';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dday, isNewSince } from '../src/index.ts';

test('isNewSince: 회사 채용 사이트 공고는 since의 기기 날짜와 견준다 (+9시간 고정이 아니다)', () => {
  // 뉴욕 10월 18일 오후 8시 = 한국 10월 19일 오전 9시. 기기 날짜는 18일
  const since = new Date(2026, 9, 18, 20, 0).getTime();
  assert.ok(isNewSince({ id: 'career-a-1', postedAt: '2026-10-18', collectedAt: '' }, since));
  assert.ok(!isNewSince({ id: 'career-a-2', postedAt: '2026-10-17', collectedAt: '' }, since));
});

test('dday: 기기 시간대 날짜로 센다', () => {
  const late = new Date(2026, 9, 16, 22, 0);
  assert.equal(dday('2026-10-16', late), '오늘 마감');
  assert.equal(dday('2026-10-17', late), 'D-1');
  assert.equal(dday({ deadline: '2026-10-16', deadlineTime: '18:00' }, late), '마감');
});
