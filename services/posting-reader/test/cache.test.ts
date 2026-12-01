import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ResultCache } from '../src/cache.ts';

test('어느 주소로 넣어도 개수 상한을 지키고, 가장 먼저 넣은 것부터 뺀다', () => {
  const c = new ResultCache(3);
  c.set('job:1', { a: 1 }, 200, 0);
  c.set('home:x', { a: 2 }, 200, 0);
  c.set('co:y', { a: 3 }, 404, 0);
  // 다시 넣은 것은 새것이 된다
  c.set('job:1', { a: 4 }, 200, 0);
  c.set('https://posting', { a: 5 }, 200, 0);
  assert.equal(c.size, 3);
  assert.equal(c.get('home:x', 1000, 1), undefined);
  assert.deepEqual(c.get('job:1', 1000, 1)?.value, { a: 4 });
  assert.equal(c.get('co:y', 1000, 1)?.status, 404);
});

test('유효 시간이 지난 것은 돌려주지 않고 지운다', () => {
  const c = new ResultCache(10);
  c.set('k', 1, 200, 0);
  assert.ok(c.get('k', 100, 50));
  assert.equal(c.get('k', 100, 100), undefined);
  assert.equal(c.size, 0);
});
