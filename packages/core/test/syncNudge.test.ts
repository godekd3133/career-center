import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterSyncNudge, emptySyncNudge, syncNudgeDue } from '../src/syncNudge.ts';

test('보관함 안내: 카드 3장에 처음, 나중에를 누르면 6장에 한 번 더, 그 뒤로는 묻지 않는다', () => {
  let memo = emptySyncNudge();
  assert.equal(syncNudgeDue(2, false, memo), false);
  assert.equal(syncNudgeDue(3, false, memo), true);
  memo = afterSyncNudge(memo, 3, false);
  assert.equal(syncNudgeDue(5, false, memo), false);
  assert.equal(syncNudgeDue(6, false, memo), true);
  memo = afterSyncNudge(memo, 6, false);
  assert.equal(syncNudgeDue(20, false, memo), false);
});

test('보관함 안내: 이미 켰거나 켜기로 했으면 묻지 않는다', () => {
  assert.equal(syncNudgeDue(5, true, emptySyncNudge()), false);
  const on = afterSyncNudge(emptySyncNudge(), 3, true);
  assert.equal(syncNudgeDue(10, false, on), false);
});

test('보관함 안내: 처음 물을 때 카드가 이미 많았으면 3장 더 쌓인 뒤에 다시', () => {
  const memo = afterSyncNudge(emptySyncNudge(), 7, false);
  assert.equal(syncNudgeDue(8, false, memo), false);
  assert.equal(syncNudgeDue(10, false, memo), true);
});
