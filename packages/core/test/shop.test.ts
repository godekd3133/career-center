import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canBuy, ownedItems, seasonDaysLeft, seasonOf, seedBalance, seedsEarned, SHOP_ITEMS, shopOnSale, WARDROBE, type WardrobeInput } from '../src/index.ts';

const empty = (): WardrobeInput => ({ profile: { experiences: [] } as never, quests: [], sessions: [], goals: [] });
const card = (id: string) => ({ id, title: id, org: '', period: '', situation: '', action: '', result: '', skills: [] });
const session = (qs: string[]) => ({ id: 's', createdAt: '2026-10-01T00:00:00Z', answers: qs.map((questionId) => ({ questionId, metrics: {} })) }) as never;

test('시즌: 달로 나누고 끝날 때까지 남은 날을 센다', () => {
  assert.equal(seasonOf(new Date(2026, 2, 1)), 'spring');
  assert.equal(seasonOf(new Date(2026, 7, 31)), 'summer');
  assert.equal(seasonOf(new Date(2026, 9, 19)), 'autumn');
  assert.equal(seasonOf(new Date(2026, 11, 1)), 'winter');
  assert.equal(seasonOf(new Date(2027, 1, 28)), 'winter');
  assert.equal(seasonDaysLeft(new Date(2026, 10, 30)), 1, '가을 마지막 날');
  assert.equal(seasonDaysLeft(new Date(2026, 11, 31)), 60, '12월 31일에서 3월 1일까지');
  assert.equal(seasonDaysLeft(new Date(2026, 4, 31)), 1);
});

test('해바라기씨: 실제로 해낸 일에서만 생긴다', () => {
  assert.equal(seedsEarned(empty()), 0);
  const i = empty();
  i.profile.experiences = [card('a'), card('b')] as never;
  // 같은 질문을 두 번 답해도 한 번만 센다
  i.sessions = [session(['q1', 'q2', 'q2']), { ...(session([]) as object), id: 'x' } as never];
  assert.equal(seedsEarned(i), 2 * 10 + 20 + 2 * 5);
});

test('상점: 씨앗이 모자라거나 시즌이 아니면 못 사고, 산 만큼 씨앗이 준다', () => {
  const i = empty();
  i.profile.experiences = Array.from({ length: 10 }, (_, k) => card(`c${k}`)) as never; // 100개
  const autumn = new Date(2026, 9, 19);
  assert.deepEqual(canBuy('balloon', i, [], autumn), { ok: true });
  assert.deepEqual(canBuy('crown', i, [], autumn), { ok: false, reason: 'seeds' });
  assert.deepEqual(canBuy('santahat', i, [], autumn), { ok: false, reason: 'season' });
  assert.deepEqual(canBuy('balloon', i, ['balloon'], autumn), { ok: false, reason: 'owned' });
  assert.equal(seedBalance(i, ['balloon']), 0);
  assert.equal(seedBalance(i, ['balloon', 'balloon']), 0, '같은 아이템은 한 번만 값을 센다');
  assert.ok(shopOnSale(autumn).every((s) => !s.season || s.season === 'autumn'));
  assert.ok(shopOnSale(autumn).some((s) => s.id === 'pumpkinhat'));
});

test('상점 아이템: 산 것만 내 옷장에 들어오고 그냥 생기지 않는다', () => {
  const i = empty();
  i.profile.experiences = [card('a')] as never;
  const ids = ownedItems(i, ['crown']).map((w) => w.id);
  assert.ok(ids.includes('crown'));
  assert.ok(!ids.includes('balloon'));
  assert.ok(SHOP_ITEMS.every((s) => WARDROBE.some((w) => w.id === s.id)));
  assert.equal(new Set(WARDROBE.map((w) => w.id)).size, WARDROBE.length, '아이템 id가 겹치지 않는다');
});
