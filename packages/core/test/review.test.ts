import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rating } from 'ts-fsrs';
import { reviewGrade, reviewState } from '../src/index.ts';

const at = (day: string, hour = 10) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString();

test('점수를 간격 반복 평가로 바꾼다', () => {
  assert.equal(reviewGrade(30), Rating.Again);
  assert.equal(reviewGrade(60), Rating.Hard);
  assert.equal(reviewGrade(75), Rating.Good);
  assert.equal(reviewGrade(90), Rating.Easy);
});

test('낮은 점수면 다음 날, 좋아질수록 길게 다시 묻는다', () => {
  assert.equal(reviewState([{ at: at('2026-10-18', 23), score: 40 }])?.dueDay, '2026-10-19');
  assert.equal(reviewState([{ at: at('2026-10-18'), score: 40 }, { at: at('2026-10-19'), score: 40 }])?.dueDay, '2026-10-20', '계속 낮으면 매일');
  const good = reviewState([{ at: at('2026-10-18'), score: 40 }, { at: at('2026-10-19'), score: 75 }]);
  assert.equal(good?.dueDay, '2026-10-22');
  assert.equal(good?.mastered, false);
});

test('밤늦게 답해도 시간이 아니라 날짜로 센다', () => {
  const late = reviewState([{ at: at('2026-10-18', 23), score: 40 }, { at: at('2026-10-19', 23), score: 75 }]);
  const early = reviewState([{ at: at('2026-10-18', 8), score: 40 }, { at: at('2026-10-19', 8), score: 75 }]);
  assert.equal(late?.dueDay, early?.dueDay);
});

test('잘 답해서 간격이 일주일을 넘으면 익힌 것으로 본다', () => {
  const s = reviewState([{ at: at('2026-10-18'), score: 40 }, { at: at('2026-10-19'), score: 75 }, { at: at('2026-10-22'), score: 80 }]);
  assert.equal(s?.mastered, true);
});

test('잴 수 없었던 답은 차례 계산에서 뺀다', () => {
  assert.equal(reviewState([{ at: at('2026-10-18'), score: null }]), null);
  assert.equal(reviewState([{ at: at('2026-10-18'), score: 40 }, { at: at('2026-10-19'), score: null }])?.dueDay, '2026-10-19');
});
