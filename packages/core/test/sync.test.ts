import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64ToBytes, bytesToBase64, mergeEntry, pruneClocks, stampClocks, MERGE_RULES, type BundleEntry, type Clocks } from '../src/index.ts';

test('base64: 13만 바이트가 넘어도 변환하고 되돌린다', () => {
  const bytes = new Uint8Array(300_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
  const b64 = bytesToBase64(bytes);
  assert.equal(b64, Buffer.from(bytes).toString('base64'));
  assert.deepEqual(base64ToBytes(b64), bytes);
});

test('base64: 빈 배열과 짧은 배열', () => {
  assert.equal(bytesToBase64(new Uint8Array()), '');
  assert.equal(bytesToBase64(new Uint8Array([1, 2, 3])), 'AQID');
});

const SESS = 'cc.sessions.v1';
const s = (id: string, createdAt: string, extra: Record<string, unknown> = {}) => ({ id, createdAt, ...extra });

test('stampClocks: 새로 생긴 항목, 바뀐 항목, 지운 항목에 시계를 찍는다', () => {
  const rule = MERGE_RULES[SESS];
  const prev = [s('a', '1'), s('b', '1'), s('c', '1')];
  const next = [s('a', '1'), s('b', '1', { status: 'completed' }), s('d', '2')];
  const c = stampClocks(rule, prev, next, {}, 'T1')!;
  assert.deepEqual(c[''], { b: { at: 'T1' }, c: { at: 'T1', gone: true }, d: { at: 'T1' } });
  assert.equal(stampClocks(rule, next, next, c, 'T2'), null, '바뀐 게 없으면 null');
});

test('stampClocks: 지웠다가 다시 넣으면 gone이 풀린다', () => {
  const rule = MERGE_RULES['cc.savedjobs.v1'];
  const clocks: Clocks = { '': { j1: { at: 'T1', gone: true } } };
  const c = stampClocks(rule, [], [{ id: 'j1' }], clocks, 'T2')!;
  assert.deepEqual(c[''].j1, { at: 'T2' });
});

test('두 기기에서 각각 본 면접 기록이 모두 남는다', () => {
  const local: BundleEntry = { value: [s('l1', '2026-10-02'), s('base', '2026-10-01')], at: 'T2', items: { '': { l1: { at: 'T2' } } } };
  const remote: BundleEntry = { value: [s('r1', '2026-10-03'), s('base', '2026-10-01')], at: 'T3', items: { '': { r1: { at: 'T3' } } } };
  const m = mergeEntry(SESS, local, remote)!;
  assert.deepEqual((m.value as { id: string }[]).map((x) => x.id), ['r1', 'l1', 'base'], '만든 시각 최신순');
  assert.equal(m.at, 'T3');
});

test('같은 id는 더 최근에 바뀐 쪽이 남는다 (묶음 시각과 상관없이)', () => {
  const local: BundleEntry = { value: [{ id: 'g', company: '이 기기에서 고침' }, { id: 'x' }], at: 'T9', items: { '': { g: { at: 'T5' }, x: { at: 'T9' } } } };
  const remote: BundleEntry = { value: [{ id: 'g', company: '금고에서 고침' }], at: 'T6', items: { '': { g: { at: 'T6' } } } };
  const m = mergeEntry('cc.goals.v1', local, remote)!;
  const g = (m.value as { id: string; company?: string }[]).find((x) => x.id === 'g');
  assert.equal(g?.company, '금고에서 고침');
});

test('지운 항목은 다른 기기가 더 나중에 다른 걸 고쳐도 되살아나지 않는다', () => {
  // A 기기가 T2에 goal-x를 지웠고, 아직 모르는 B 기기가 T3에 다른 목표를 추가했다
  const a: BundleEntry = { value: [{ id: 'keep' }], at: 'T2', items: { '': { x: { at: 'T2', gone: true } } } };
  const b: BundleEntry = { value: [{ id: 'new' }, { id: 'x' }, { id: 'keep' }], at: 'T3', items: { '': { new: { at: 'T3' } } } };
  const onA = mergeEntry('cc.goals.v1', a, b)!;
  assert.deepEqual((onA.value as { id: string }[]).map((x) => x.id).sort(), ['keep', 'new']);
  assert.equal(onA.items![''].x.gone, true, '지운 표시는 계속 들고 간다');
  const onB = mergeEntry('cc.goals.v1', b, a)!;
  assert.deepEqual((onB.value as { id: string }[]).map((x) => x.id).sort(), ['keep', 'new']);
});

test('지운 뒤 다시 저장한 항목은 남는다', () => {
  const a: BundleEntry = { value: [], at: 'T2', items: { '': { j: { at: 'T2', gone: true } } } };
  const b: BundleEntry = { value: [{ id: 'j' }], at: 'T4', items: { '': { j: { at: 'T4' } } } };
  const m = mergeEntry('cc.savedjobs.v1', a, b)!;
  assert.deepEqual(m.value, [{ id: 'j' }]);
});

test('프로필: 이름은 나중에 쓴 쪽, 경험 카드는 id로 합친다', () => {
  const local: BundleEntry = { value: { name: '민', experiences: [{ id: 'e1' }], skills: ['a'] }, at: 'T2', items: { experiences: { e1: { at: 'T2' } } } };
  const remote: BundleEntry = { value: { name: '민규', experiences: [{ id: 'e2' }], skills: ['b'] }, at: 'T3', items: { experiences: { e2: { at: 'T3' } } } };
  const m = mergeEntry('cc.profile.v1', local, remote)!;
  const v = m.value as { name: string; experiences: { id: string }[]; skills: string[] };
  assert.equal(v.name, '민규');
  assert.deepEqual(v.skills, ['b']);
  assert.deepEqual(v.experiences.map((e) => e.id).sort(), ['e1', 'e2']);
});

test('설정 같은 값은 묶음 시각이 최근인 쪽이 이기고, 같으면 null', () => {
  const l: BundleEntry = { value: { provider: 'demo' }, at: 'T5' };
  const r: BundleEntry = { value: { provider: 'anthropic-api' }, at: 'T4' };
  assert.equal(mergeEntry('cc.settings.v1', l, r), null);
  assert.deepEqual(mergeEntry('cc.settings.v1', r, l)?.value, { provider: 'demo' });
  assert.equal(mergeEntry('cc.settings.v1', l, { ...l }), null);
});

test('코드로 이을 때는 금고를 따른다 (새 기기의 시작 흐름이 더 최근이어도)', () => {
  const fresh: BundleEntry = { value: { look: 'a' }, at: '2026-10-18T10:00:00Z' };
  const vault: BundleEntry = { value: { look: 'd', equip: { hat: 'h1' } }, at: '2026-10-10T10:00:00Z' };
  assert.equal(mergeEntry('cc.avatar.v1', fresh, vault), null);
  assert.deepEqual(mergeEntry('cc.avatar.v1', fresh, vault, { preferRemote: true })?.value, vault.value);
  // 목록은 여전히 합친다
  const ls: BundleEntry = { value: [{ id: 'n' }], at: 'T9' };
  const rs: BundleEntry = { value: [{ id: 'o' }], at: 'T1' };
  assert.deepEqual((mergeEntry('cc.goals.v1', ls, rs, { preferRemote: true })!.value as { id: string }[]).map((x) => x.id), ['o', 'n']);
});

test('이 규칙 전에 저장된 시계 없는 항목도 합친다', () => {
  const l: BundleEntry = { value: [{ id: 'a', v: 1 }], at: 'T1' };
  const r: BundleEntry = { value: [{ id: 'a', v: 2 }, { id: 'b' }], at: 'T2' };
  const m = mergeEntry('cc.quests.v1', l, r)!;
  assert.deepEqual(m.value, [{ id: 'a', v: 2 }, { id: 'b' }]);
});

test('개수 한도를 넘으면 잘리고, 잘린 것은 지운 표시가 남는다', () => {
  const mk = (n: number, p: string) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, at: `2026-10-${String(10 + (i % 9)).padStart(2, '0')}T${p === 'l' ? '01' : '02'}` }));
  const m = mergeEntry('cc.inbox.v1', { value: mk(150, 'l'), at: 'T1' }, { value: mk(150, 'r'), at: 'T2' })!;
  assert.equal((m.value as unknown[]).length, 200);
  assert.equal(Object.values(m.items!['']).filter((c) => c.gone).length, 100);
});

test('pruneClocks: 오래된 지운 표시만 걷어 낸다', () => {
  const now = Date.parse('2026-10-18T00:00:00Z');
  const c = pruneClocks({ '': { old: { at: '2026-01-01T00:00:00Z', gone: true }, recent: { at: '2026-10-01T00:00:00Z', gone: true }, live: { at: '2025-01-01T00:00:00Z' } } }, now);
  assert.deepEqual(Object.keys(c['']).sort(), ['live', 'recent']);
});

test('같은 내용이면 null', () => {
  const e: BundleEntry = { value: [{ id: 'a' }], at: 'T1', items: { '': { a: { at: 'T1' } } } };
  assert.equal(mergeEntry('cc.goals.v1', e, { ...e }), null);
});
