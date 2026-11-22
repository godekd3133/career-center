import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutSavedSec, needsCut } from '../src/index.ts';

test('needsCut: 말로 답했고 권장 시간을 넘긴 답만', () => {
  assert.equal(needsCut({ metrics: { timeStatus: 'over' } }), true);
  assert.equal(needsCut({ typed: true, metrics: { timeStatus: 'over' } }), false);
  assert.equal(needsCut({ metrics: { timeStatus: 'ok' } }), false);
  assert.equal(needsCut({ metrics: { timeStatus: 'over', measured: false } }), false);
});

test('cutSavedSec: 잘라 낸 글자 비율만큼 시간이 준다', () => {
  const t = '가나다라마바사아자차 카타파하가나다라마바';
  assert.equal(cutSavedSec(t, ['가나다라마바사아자차'], 100), 50);
  assert.equal(cutSavedSec(t, [], 100), 0);
  assert.equal(cutSavedSec('', ['가나다'], 100), 0);
  assert.equal(cutSavedSec(t, [t, t], 100), 100, '답보다 많이 자를 수는 없다');
});
