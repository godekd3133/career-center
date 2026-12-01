import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickStrengths, rankStrength, strengthFamily, strengthProfile, STRENGTH_COPY, STRENGTH_KEYS, type InterviewSession } from '@cc/core';

const home = await mkdtemp(join(tmpdir(), 'cc-strength-'));
process.env.CC_DATA_HOME = home;
process.env.PEER_DEVICES_PER_IP_DAY = '100';
const { forgetDevice, resetPeerForTest, StrengthSubmit, submitStrength } = await import('../src/peerQuestions.ts');

async function fresh() {
  resetPeerForTest();
  await rm(join(home, 'peer', 'rows.json'), { force: true });
}
const person = (i: number) => ({ device: `device-${i}-xxxxxxxxxxxx`, ip: `10.0.${Math.floor(i / 200)}.${i % 200}` });

async function crowd(n: number, family: string | null, result: (i: number) => number) {
  for (let i = 1; i <= n; i++) await submitStrength(person(i), { family, values: { result: result(i), fillers: 3 } });
}

test('견줄 사람이 20명보다 적으면 순위를 내지 않는다', async () => {
  await fresh();
  await crowd(18, 'dev', () => 1.5);
  const r = await submitStrength(person(99), { family: 'dev', values: { result: 2.8 } });
  assert.deepEqual(r.ranks, {});
});

test('같은 직군이 넉넉하면 직군 안에서 견주고, 모자라면 전체와 견준다', async () => {
  await fresh();
  await crowd(25, 'dev', (i) => (i % 10) * 0.3);
  const dev = await submitStrength(person(99), { family: 'dev', values: { result: 2.9 } });
  assert.equal(dev.scope, 'family');
  assert.equal(dev.ranks.result?.people, 25);
  assert.equal(dev.ranks.result?.top, 5);
  const game = await submitStrength(person(98), { family: 'game', values: { result: 0 } });
  assert.equal(game.scope, 'all');
  assert.ok((game.ranks.result?.top ?? 0) >= 90);
});

test('낮을수록 좋은 항목은 뒤집어 센다', () => {
  assert.equal(rankStrength('fillers', 0.5, Array(20).fill(4)).top, 5);
  assert.equal(rankStrength('fillers', 8, Array(20).fill(4)).top, 100);
});

test('같은 기기는 한 줄만 남기고, 지우면 사라진다', async () => {
  await fresh();
  await crowd(20, null, () => 2);
  for (let k = 0; k < 5; k++) await submitStrength(person(1), { family: null, values: { result: 2 } });
  const r = await submitStrength(person(99), { family: null, values: { result: 1 } });
  assert.equal(r.ranks.result?.people, 20);
  await forgetDevice(person(1).device);
  const after = await submitStrength(person(99), { family: null, values: { result: 1 } });
  assert.equal(after.ranks.result, undefined);
});

test('범위 밖 값은 잘라 넣고, 모르는 항목과 직군은 받지 않는다', async () => {
  assert.equal(StrengthSubmit.safeParse({ family: 'dev', values: { secret: 1 } }).success, false);
  assert.equal(StrengthSubmit.safeParse({ family: 'nope', values: {} }).success, false);
  await fresh();
  await crowd(20, null, () => 99);
  const r = await submitStrength(person(99), { family: null, values: { result: 3 } });
  // 99는 3으로 잘려서 모두 같은 점수다
  assert.equal(r.ranks.result?.avg, 3);
});

const answer = (rubric: number, opts: { typed?: boolean; time?: 'ok' | 'over'; fillers?: number } = {}) =>
  ({
    questionId: 'q',
    transcript: '답',
    typed: opts.typed,
    metrics: { measured: true, wordsMeasured: true, durationSec: 60, timeStatus: opts.time ?? 'ok', startLatencySec: 1.2, fillerPerMin: opts.fillers ?? 2 },
    feedback: { contentRubric: { answered: rubric, myPart: rubric, result: rubric, reasoning: rubric, order: rubric } },
  }) as unknown as InterviewSession['answers'][number];

test('내 기록에서 견줄 숫자를 뽑는다. 적게 쌓였으면 그 항목은 뺀다', () => {
  const sessions = [{ answers: [answer(3), answer(2, { time: 'over' }), answer(1, { typed: true })] }] as InterviewSession[];
  const p = strengthProfile(sessions, [{ result: '전환율 12% 올림' }, { result: '' }]);
  assert.equal(p.values.result, 2);
  assert.equal(p.values.timeOk, undefined);
  assert.equal(p.values.cards, undefined);
  const more = strengthProfile([{ answers: [answer(3), answer(3), answer(2, { time: 'over' })] }] as InterviewSession[], [{ result: '12%' }, { result: '3명' }, { result: '' }]);
  assert.equal(more.values.timeOk, 0.65);
  assert.equal(more.values.cardNumbers, 0.65);
  assert.equal(more.basis.inTime, 2);
});

test('강점은 상위 30% 안에서 두 개까지, 보강할 점은 가장 처진 하나', () => {
  const values = { result: 3, order: 2.8, answered: 2.5, fillers: 6, cards: 4 };
  const r = (top: number) => ({ top, people: 30, avg: 1 });
  const { strengths, weak } = pickStrengths(values, { result: r(5), order: r(15), answered: r(25), fillers: r(80), cards: r(65) });
  assert.deepEqual(strengths.map((s) => s.key), ['result', 'order']);
  assert.equal(weak?.key, 'fillers');
});

test('문구는 합격이나 실력을 말하지 않는다', () => {
  for (const k of STRENGTH_KEYS) {
    const c = STRENGTH_COPY[k];
    const text = [c.label, c.action, c.mine(1, { rubricAnswers: 5, spoken: 5, inTime: 3, wordAnswers: 5, cards: 5, numbered: 2 }), c.compare(1, 1)].join(' ');
    assert.doesNotMatch(text, /합격|경쟁력|실력|근거|증거|기준|·/);
  }
  assert.equal(strengthFamily(['백엔드 개발']), 'dev');
  assert.equal(strengthFamily([]), null);
});
