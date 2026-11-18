import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY_CACHE_TTL, companyCacheKey, isCompanyFresh, overflowKeys, pickPrefetch, shouldPrefetch } from '../src/index.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 9, 20);

test('companyCacheKey: 고른 회사와 지역이 다르면 다른 열쇠, 지역은 200자까지', () => {
  assert.notEqual(companyCacheKey('토스', undefined, '서울'), companyCacheKey('토스', '123', '서울'));
  assert.notEqual(companyCacheKey('토스', undefined, '서울'), companyCacheKey('토스', undefined, '부산'));
  assert.equal(companyCacheKey('토스', undefined, 'a'.repeat(300)), companyCacheKey('토스', undefined, 'a'.repeat(200)));
  assert.equal(companyCacheKey('토스', '', ''), companyCacheKey('토스', undefined, ''));
});

test('isCompanyFresh: 찾은 회사는 7일, 못 찾았거나 여러 곳이면 하루', () => {
  assert.equal(COMPANY_CACHE_TTL.found, 7 * DAY);
  assert.equal(isCompanyFresh({ at: now - 6 * DAY, status: 'found' }, now), true);
  assert.equal(isCompanyFresh({ at: now - 8 * DAY, status: 'found' }, now), false);
  assert.equal(isCompanyFresh({ at: now - 2 * 60 * 60 * 1000, status: 'none' }, now), true);
  assert.equal(isCompanyFresh({ at: now - 2 * DAY, status: 'none' }, now), false);
  assert.equal(isCompanyFresh({ at: now - 2 * DAY, status: 'many' }, now), false);
  // 기기 시계가 뒤로 갔으면 새로 받는다
  assert.equal(isCompanyFresh({ at: now + DAY, status: 'found' }, now), false);
});

test('overflowKeys: 상한을 넘은 만큼 오래된 것부터', () => {
  const entries = [
    { key: 'c', at: 3 },
    { key: 'a', at: 1 },
    { key: 'd', at: 4 },
    { key: 'b', at: 2 },
  ];
  assert.deepEqual(overflowKeys(entries, 4), []);
  assert.deepEqual(overflowKeys(entries, 2), ['a', 'b']);
  assert.deepEqual(overflowKeys(entries, 0), ['a', 'b', 'c', 'd']);
});

test('pickPrefetch: 보이는 것 먼저, 그다음 위쪽부터, 받은 것과 겹친 것은 빼고 예산까지', () => {
  const list = [
    { key: 'a', visible: false, order: 0 },
    { key: 'b', visible: true, order: 5 },
    { key: 'c', visible: true, order: 3 },
    { key: 'd', visible: false, order: 1 },
    { key: 'c', visible: false, order: 7 },
    { key: 'e', visible: true, order: 4 },
  ];
  assert.deepEqual(pickPrefetch(list, () => false, 10), ['c', 'e', 'b', 'a', 'd']);
  assert.deepEqual(pickPrefetch(list, (k) => k === 'e', 3), ['c', 'b', 'a']);
  assert.deepEqual(pickPrefetch(list, () => false, 0), []);
});

test('shouldPrefetch: 데이터 절약 모드나 2g면 받지 않는다', () => {
  assert.equal(shouldPrefetch(undefined), true);
  assert.equal(shouldPrefetch({ effectiveType: '4g' }), true);
  assert.equal(shouldPrefetch({ effectiveType: '3g' }), true);
  assert.equal(shouldPrefetch({ effectiveType: '2g' }), false);
  assert.equal(shouldPrefetch({ effectiveType: 'slow-2g' }), false);
  assert.equal(shouldPrefetch({ saveData: true, effectiveType: '4g' }), false);
});
