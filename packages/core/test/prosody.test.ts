import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProsody, analyzeSpeech, type ProsodyTrack } from '../src/index.ts';

/** 말 덩어리(ms)와 쉼을 번갈아 만든다. 덩어리 안 높이와 음량은 함수로 정한다 */
function track(phrases: number[], pitchAt: (i: number, k: number) => number, levelAt: (k: number, n: number) => number = () => 0.1): ProsodyTrack {
  const t: ProsodyTrack = { intervalMs: 100, levels: [], pitches: [], voiced: [] };
  phrases.forEach((ms, i) => {
    const n = ms / 100;
    for (let k = 0; k < n; k++) {
      t.levels.push(levelAt(k, n));
      t.pitches.push(pitchAt(i, k));
      t.voiced.push(true);
    }
    for (let k = 0; k < 8; k++) {
      t.levels.push(0.002);
      t.pitches.push(null);
      t.voiced.push(false);
    }
  });
  return t;
}

test('높이가 거의 그대로면 단조롭다고 본다', () => {
  const m = analyzeProsody(track([2000, 2000, 2000], () => 150));
  assert.ok(m);
  assert.equal(m.monotone, true);
  assert.equal(m.pitchSpreadSt, 0);
});

test('높낮이가 있으면 단조롭지 않다', () => {
  // 120~240Hz를 오르내린다 (한 옥타브 폭)
  const m = analyzeProsody(track([2000, 2000, 2000], (_i, k) => 120 * 2 ** ((k % 10) / 10)));
  assert.ok(m);
  assert.equal(m.monotone, false);
  assert.ok(m.pitchSpreadSt > 2);
});

test('덩어리 끝마다 목소리가 작아지면 끝을 흐린다고 본다', () => {
  const fade = (k: number, n: number) => (k >= n - 5 ? 0.02 : 0.1);
  const m = analyzeProsody(track([2000, 2000, 2000, 2000], () => 150, fade));
  assert.ok(m);
  assert.equal(m.phrases, 4);
  assert.equal(m.trailedPhrases, 4);
  assert.equal(m.trailOff, true);
});

test('끝까지 크기가 같으면 흐리지 않는다', () => {
  const m = analyzeProsody(track([2000, 2000, 2000], () => 150));
  assert.equal(m?.trailOff, false);
  assert.equal(m?.trailedPhrases, 0);
});

test('말한 시간이 짧으면 재지 않는다', () => {
  assert.equal(analyzeProsody(track([2000], () => 150)), undefined);
});

test('옥타브를 잘못 잡은 값은 퍼짐 계산에서 뺀다', () => {
  const m = analyzeProsody(track([2000, 2000, 2000], (_i, k) => (k === 3 ? 600 : 150)));
  assert.equal(m?.monotone, true);
});

test('말하기 분석이 말투 결과와 안내를 함께 낸다', () => {
  const fade = (k: number, n: number) => (k >= n - 5 ? 0.02 : 0.1);
  const m = analyzeSpeech({
    transcript: '저는 지난 프로젝트에서 데이터 파이프라인을 맡아 처리 시간을 절반으로 줄였습니다',
    durationMs: 10000,
    timeLimitSec: 60,
    prosody: track([2000, 2000, 2000, 2000], () => 150, fade),
  });
  assert.equal(m.prosody?.monotone, true);
  assert.ok(m.notes.some((n) => n.includes('높낮이')));
  assert.ok(m.notes.some((n) => n.includes('4번 중 4번')));
});
