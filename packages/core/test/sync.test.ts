import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64ToBytes, bytesToBase64, mergeEntry, pruneClocks, stampClocks, MERGE_RULES, PRUNED_PATH, type BundleEntry, type Clocks } from '../src/index.ts';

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

test('pruneClocks: 400일 넘은 지운 표시만 걷어 내고 물때를 남긴다', () => {
  const now = Date.parse('2026-10-18T00:00:00Z');
  const c = pruneClocks(
    {
      '': {
        old: { at: '2025-08-01T00:00:00Z', gone: true },
        older: { at: '2025-01-01T00:00:00Z', gone: true },
        mid: { at: '2026-01-01T00:00:00Z', gone: true },
        recent: { at: '2026-10-01T00:00:00Z', gone: true },
        live: { at: '2025-01-01T00:00:00Z' },
      },
    },
    now,
  );
  assert.deepEqual(Object.keys(c['']).sort(), ['live', 'mid', 'recent'], '180일 넘었어도 400일 안이면 남긴다');
  assert.deepEqual(c[PRUNED_PATH][''], { at: '2025-08-01T00:00:00Z' }, '걷어 낸 것 중 가장 늦은 시각');
  // 다시 걷어 내도 물때는 줄지 않는다
  assert.deepEqual(pruneClocks(c, now)[PRUNED_PATH][''], { at: '2025-08-01T00:00:00Z' });
});

test('물때: 오래 쉬던 기기가 들고 온, 걷어 낸 지운 항목은 되살아나지 않는다', () => {
  // A는 x를 2025-06에 지웠고 400일이 지나 표시를 걷어 냈다. B는 그 전부터 쉬던 기기라 x를 그대로 들고 있다
  const a: BundleEntry = { value: [{ id: 'keep' }], at: '2026-11-01T00:00:00Z', items: { '': { keep: { at: '2025-01-01T00:00:00Z' } }, [PRUNED_PATH]: { '': { at: '2025-06-01T00:00:00Z' } } } };
  const b: BundleEntry = { value: [{ id: 'keep' }, { id: 'x' }, { id: 'fresh' }], at: '2026-11-20T00:00:00Z', items: { '': { keep: { at: '2025-01-01T00:00:00Z' }, x: { at: '2025-03-01T00:00:00Z' }, fresh: { at: '2026-11-20T00:00:00Z' } } } };
  const onA = mergeEntry('cc.goals.v1', a, b)!;
  assert.deepEqual((onA.value as { id: string }[]).map((g) => g.id).sort(), ['fresh', 'keep'], '물때 뒤에 만든 항목은 남긴다');
  assert.equal(onA.items![PRUNED_PATH][''].at, '2025-06-01T00:00:00Z', '물때는 합친 쪽에도 남는다');
  const onB = mergeEntry('cc.goals.v1', b, a)!;
  assert.deepEqual((onB.value as { id: string }[]).map((g) => g.id).sort(), ['fresh', 'keep']);
  // 물때 없이 시계만 없는 경우는 예전처럼 남긴다
  const plain = mergeEntry('cc.goals.v1', { value: [{ id: 'keep' }], at: 'T1' }, { value: [{ id: 'keep' }, { id: 'x' }], at: 'T2' })!;
  assert.deepEqual((plain.value as { id: string }[]).map((g) => g.id), ['keep', 'x']);
});

test('목표: 두 기기가 같은 목표의 다른 칸을 고치면 둘 다 남는다', () => {
  const rule = MERGE_RULES['cc.goals.v1'];
  const base = [{ id: 'g', company: '가', role: '개발', debriefs: [{ id: 'd0', note: '처음' }], tailored: [] as unknown[] }];
  const baseClocks: Clocks = { '': { g: { at: 'T1' } } };
  // A 기기: 복기 하나를 더 쓰고 d0을 지우고 직무를 고쳤다
  const aVal = [{ id: 'g', company: '가', role: '백엔드', debriefs: [{ id: 'd1', note: 'A에서' }], tailored: [] }];
  const aClocks = stampClocks(rule, base, aVal, baseClocks, 'T2')!;
  assert.equal(aClocks['g/debriefs'].d0.gone, true);
  assert.equal(aClocks['g/*'].role.at, 'T2');
  assert.equal(aClocks['g/*'].company, undefined, '안 바뀐 칸은 찍지 않는다');
  // B 기기: 맞춘 자소서를 하나 만들고 회사 이름을 고쳤다 (A보다 나중)
  const bVal = [{ id: 'g', company: '가나', role: '개발', debriefs: [{ id: 'd0', note: '처음' }], tailored: [{ id: 't1', text: 'B에서' }] }];
  const bClocks = stampClocks(rule, base, bVal, baseClocks, 'T3')!;
  for (const [l, r] of [
    [{ value: aVal, at: 'T2', items: aClocks }, { value: bVal, at: 'T3', items: bClocks }],
    [{ value: bVal, at: 'T3', items: bClocks }, { value: aVal, at: 'T2', items: aClocks }],
  ] as [BundleEntry, BundleEntry][]) {
    const m = mergeEntry('cc.goals.v1', l, r)!;
    const g = (m.value as Record<string, unknown>[])[0];
    assert.equal(g.company, '가나');
    assert.equal(g.role, '백엔드', '먼저 고친 칸도 덮이지 않는다');
    assert.deepEqual(g.debriefs, [{ id: 'd1', note: 'A에서' }], '지운 복기는 되살아나지 않는다');
    assert.deepEqual(g.tailored, [{ id: 't1', text: 'B에서' }]);
    assert.equal(m.items!['g/debriefs'].d0.gone, true);
    assert.equal(m.items!['g/tailored'].t1.at, 'T3');
  }
});

test('목표: 칸을 지운 쪽이 더 나중이면 그 칸은 비워 둔다', () => {
  const rule = MERGE_RULES['cc.goals.v1'];
  const base = [{ id: 'g', company: '가', archivedAt: 'X' }];
  const aVal = [{ id: 'g', company: '가' }];
  const aClocks = stampClocks(rule, base, aVal, {}, 'T5')!;
  assert.deepEqual(aClocks['g/*'].archivedAt, { at: 'T5', gone: true });
  const bVal = [{ id: 'g', company: '가나', archivedAt: 'X' }];
  const bClocks = stampClocks(rule, base, bVal, {}, 'T6')!;
  const g = (mergeEntry('cc.goals.v1', { value: aVal, at: 'T5', items: aClocks }, { value: bVal, at: 'T6', items: bClocks })!.value as Record<string, unknown>[])[0];
  assert.deepEqual(g, { id: 'g', company: '가나' });
});

test('목표를 지우면 그 안의 시계도 버린다', () => {
  const l: BundleEntry = { value: [], at: 'T5', items: { '': { g: { at: 'T5', gone: true } } } };
  const r: BundleEntry = { value: [{ id: 'g', debriefs: [{ id: 'd' }] }], at: 'T4', items: { '': { g: { at: 'T4' } }, 'g/debriefs': { d: { at: 'T4' } } } };
  assert.equal(mergeEntry('cc.goals.v1', l, r), null, '지운 기기는 그대로');
  const m = mergeEntry('cc.goals.v1', r, l)!;
  assert.deepEqual(m.value, []);
  assert.equal(m.items!['g/debriefs'], undefined);
  assert.equal(pruneClocks({ ...r.items!, '': { g: { at: '2026-11-01T00:00:00Z', gone: true } } })['g/debriefs'], undefined);
});

test('면접 기록: 같은 면접의 답은 질문 id로 합친다', () => {
  const rule = MERGE_RULES['cc.sessions.v1'];
  const base = [{ id: 's', createdAt: '1', answers: [{ questionId: 'q1', transcript: '처음' }] }];
  const aVal = [{ id: 's', createdAt: '1', answers: [{ questionId: 'q1', transcript: '처음', feedbackDisputed: 'T2' }] }];
  const bVal = [{ id: 's', createdAt: '1', answers: [{ questionId: 'q1', transcript: '처음' }, { questionId: 'q2', transcript: '다시' }] }];
  const m = mergeEntry(SESS, { value: aVal, at: 'T2', items: stampClocks(rule, base, aVal, {}, 'T2')! }, { value: bVal, at: 'T3', items: stampClocks(rule, base, bVal, {}, 'T3')! })!;
  assert.deepEqual((m.value as { answers: unknown[] }[])[0].answers, [{ questionId: 'q1', transcript: '처음', feedbackDisputed: 'T2' }, { questionId: 'q2', transcript: '다시' }]);
});

test('약점 지도: 약점마다 더 최근에 바뀐 쪽을 남긴다', () => {
  const key = 'cc.weakness.v1';
  const rule = MERGE_RULES[key];
  const base = { filler: { seen: 1 }, pace: { seen: 1 } };
  const aVal = { filler: { seen: 2 }, pace: { seen: 1 } };
  const bVal = { filler: { seen: 1 }, pace: { seen: 2 }, star: { seen: 1 } };
  const m = mergeEntry(key, { value: aVal, at: 'T2', items: stampClocks(rule, base, aVal, {}, 'T2')! }, { value: bVal, at: 'T3', items: stampClocks(rule, base, bVal, {}, 'T3')! })!;
  assert.deepEqual(m.value, { filler: { seen: 2 }, pace: { seen: 2 }, star: { seen: 1 } });
});

test('꾸미기: 받은 아이템은 합집합, 나머지는 더 최근 쪽, 처음으로 돌린 것은 되살리지 않는다', () => {
  const key = 'cc.avatar.v1';
  const rule = MERGE_RULES[key];
  const base = { look: 'a', owned: ['room'] };
  const aVal = { look: 'b', owned: ['room', 'hat1'] };
  const bVal = { look: 'c', owned: ['room', 'pin2'] };
  const m = mergeEntry(key, { value: aVal, at: 'T2', items: stampClocks(rule, base, aVal, {}, 'T2')! }, { value: bVal, at: 'T3', items: stampClocks(rule, base, bVal, {}, 'T3')! })!;
  const v = m.value as { look: string; owned: string[] };
  assert.equal(v.look, 'c');
  assert.deepEqual([...v.owned].sort(), ['hat1', 'pin2', 'room']);
  // 기록을 다 지워 owned를 비운 기기가 더 나중이면, 다른 기기의 예전 아이템은 돌아오지 않는다
  const reset = { look: 'c', owned: [] as string[] };
  const rc = stampClocks(rule, v, reset, m.items!, 'T5')!;
  const back = mergeEntry(key, { value: reset, at: 'T5', items: rc }, { value: aVal, at: 'T2', items: stampClocks(rule, base, aVal, {}, 'T2')! });
  assert.equal(back, null);
  // 시계 없는 옛 값끼리도 합집합
  const old = mergeEntry(key, { value: { look: 'a', owned: ['x'] }, at: 'T1' }, { value: { look: 'b', owned: ['y'] }, at: 'T2' })!;
  assert.deepEqual(old.value, { look: 'b', owned: ['y', 'x'] });
});

test('같은 내용이면 null', () => {
  const e: BundleEntry = { value: [{ id: 'a' }], at: 'T1', items: { '': { a: { at: 'T1' } } } };
  assert.equal(mergeEntry('cc.goals.v1', e, { ...e }), null);
});

test('곤란한 질문과 공백기 답: 칸마다 더 최근에 바뀐 쪽을 남기고, 다른 칸은 덮지 않는다', () => {
  for (const key of ['cc.tough.v1', 'cc.gapAnswer.v1']) {
    const rule = MERGE_RULES[key];
    const lc = stampClocks(rule, {}, { g1: { v: 'l1' }, g2: { v: 'l2' } }, {}, 'T1')!;
    assert.deepEqual(lc['*'], { g1: { at: 'T1' }, g2: { at: 'T1' } });
    // 다른 기기는 나중에 g1만 고치고 g3을 새로 만들었다
    const rc = stampClocks(rule, { g1: { v: 'l1' }, g2: { v: 'l2' } }, { g1: { v: 'r1' }, g2: { v: 'l2' }, g3: { v: 'r3' } }, lc, 'T3')!;
    // 이 기기는 그 사이 g2를 고쳤다 (묶음 시각은 이 기기가 더 최근)
    const lc2 = stampClocks(rule, { g1: { v: 'l1' }, g2: { v: 'l2' } }, { g1: { v: 'l1' }, g2: { v: 'l2b' } }, lc, 'T2')!;
    const m = mergeEntry(key, { value: { g1: { v: 'l1' }, g2: { v: 'l2b' } }, at: 'T4', items: lc2 }, { value: { g1: { v: 'r1' }, g2: { v: 'l2' }, g3: { v: 'r3' } }, at: 'T3', items: rc })!;
    assert.deepEqual(m.value, { g1: { v: 'r1' }, g2: { v: 'l2b' }, g3: { v: 'r3' } }, key);
    assert.equal(m.at, 'T4');
  }
});

test('곤란한 질문: 지운 칸은 되살아나지 않고, 시계 없는 옛 값은 묶음 시각을 따른다', () => {
  const key = 'cc.tough.v1';
  const rule = MERGE_RULES[key];
  const gone = stampClocks(rule, { g1: { v: 1 }, g2: { v: 2 } }, { g2: { v: 2 } }, { '*': { g1: { at: 'T1' }, g2: { at: 'T1' } } }, 'T5')!;
  assert.deepEqual(gone['*'].g1, { at: 'T5', gone: true });
  const m = mergeEntry(key, { value: { g2: { v: 2 } }, at: 'T5', items: gone }, { value: { g1: { v: 1 }, g2: { v: 2 } }, at: 'T1', items: { '*': { g1: { at: 'T1' }, g2: { at: 'T1' } } } });
  assert.equal(m, null, '지운 칸이 금고에 남아 있어도 이 기기 값 그대로');
  const old = mergeEntry(key, { value: { g1: { v: 'old' } }, at: 'T1' }, { value: { g1: { v: 'new' }, g2: { v: 'x' } }, at: 'T2' })!;
  assert.deepEqual(old.value, { g1: { v: 'new' }, g2: { v: 'x' } });
});

test('게임 최고 점수: 게임마다 큰 점수를 남긴다', () => {
  const m = mergeEntry('cc.games.best.v1', { value: { memory: 9, switch: 3 }, at: 'T2' }, { value: { memory: 7, switch: 5, emotion: 4 }, at: 'T1' })!;
  assert.deepEqual(m.value, { memory: 9, switch: 5, emotion: 4 });
  assert.equal(mergeEntry('cc.games.best.v1', { value: { memory: 9 }, at: 'T2' }, { value: { memory: 7 }, at: 'T3' }), null, '이 기기 점수가 더 크면 그대로');
});
