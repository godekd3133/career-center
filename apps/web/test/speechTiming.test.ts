import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clipSpeechEnd,
  detectFilledPauses,
  encodeKeyterms,
  shouldAutoStop,
  spectralFlux,
  speechOnsetMs,
  toGrid,
  vadFrameTimes,
  voicedFromProbs,
  wordTimesMs,
} from '../src/lib/speechTiming.ts';

test('칸 나누기: 타이머가 1초에 한 번만 돌아도 표본이 제 시각 칸에 놓이고 빈 칸은 앞 값을 잇는다', () => {
  // 0~0.3초는 100ms마다, 그 뒤 화면이 뒤로 가 1.3초에 한 번
  const times = [0, 100, 200, 300, 1300];
  const values = [1, 2, 3, 4, 5];
  const carried = toGrid(times, values, 100, 15, { empty: 0, carry: true });
  assert.deepEqual(carried.slice(0, 5), [1, 2, 3, 4, 4]);
  assert.equal(carried[13], 5);
  assert.equal(carried[14], 5);
  const empty = toGrid<number | null>(times, values, 100, 15, { empty: null });
  assert.equal(empty[8], null);
  assert.equal(empty[13], 5);
  // 예전처럼 표본 번호로 시각을 셌다면 5번째 표본은 0.4초에 놓였다
  assert.notEqual(empty[4], 5);
});

test('칸 나누기: 한 칸에 둘 이상이면 merge로 합치고, 범위 밖 표본은 버린다', () => {
  const g = toGrid([10, 40, 90, 150, 999], [0.2, 0.9, 0.4, 0.1, 1], 100, 3, { empty: -1, merge: Math.max });
  assert.deepEqual(g, [0.9, 0.1, -1]);
});

test('목소리 감지 프레임 시각: 알림이 늦게 몰려 와도 프레임 번호로 시각을 잡는다', () => {
  // 32ms 프레임 10개가 제때 오다가, 뒤 5개는 화면 스레드가 막혀 한꺼번에 500ms에 온다
  const arrivals = [...Array.from({ length: 10 }, (_, k) => 1000 + (k + 1) * 32), 500 + 1000, 1500, 1500, 1500, 1500];
  const t = vadFrameTimes(arrivals, 32);
  assert.equal(t.length, 15);
  assert.equal(Math.round(t[0]), 1016);
  assert.equal(Math.round(t[14]), 1000 + 14 * 32 + 16);
  assert.deepEqual(vadFrameTimes([], 32), []);
});

test('말소리 확률 문턱: 켜기 0.5, 끄기 0.35 사이에서는 앞 상태를 잇고, 확률이 없는 칸은 null', () => {
  assert.deepEqual(voicedFromProbs([-1, 0.4, 0.6, 0.4, 0.3, 0.45, -1], 0.5, 0.35), [null, false, true, true, false, false, null]);
});

test('첫마디: 한 칸짜리 딸깍 소리는 넘기고 0.2초 넘게 이어진 소리부터', () => {
  assert.equal(speechOnsetMs([false, true, false, false, true, true, true], 100), 400);
  assert.equal(speechOnsetMs([false, true, false], 100), -1);
});

test('답변 길이 자르기: 마지막 소리와 마지막 단어 끝 중 늦은 쪽 + 0.3초', () => {
  // 25초에 말을 마치고 31초에 멈춤을 눌렀다
  assert.equal(clipSpeechEnd(31_000, [25_000, 24_800]), 25_300);
  assert.equal(clipSpeechEnd(31_000, [24_000, 25_500]), 25_800);
  // 멈춤을 바로 눌렀으면 녹음 길이를 넘지 않는다
  assert.equal(clipSpeechEnd(25_100, [25_000, -1]), 25_100);
  // 소리를 못 잡았으면 그대로
  assert.equal(clipSpeechEnd(10_000, [-1, -1]), 10_000);
  assert.equal(clipSpeechEnd(10_000, [8_000], 1000), 9_000);
});

test('핸즈프리 자동 멈춤: 받아쓰기 없이도 목소리가 들린 뒤 충분히 조용하면 멈춘다', () => {
  assert.equal(shouldAutoStop({ speechStartMs: -1, silentMs: 9000 }, 3000), false);
  assert.equal(shouldAutoStop({ speechStartMs: 1200, silentMs: 2900 }, 3000), false);
  assert.equal(shouldAutoStop({ speechStartMs: 1200, silentMs: 3000 }, 3000), true);
});

test('스펙트럼 변화량: 크기만 커진 같은 소리는 0, 모양이 바뀌면 커진다', () => {
  assert.equal(spectralFlux([1, 2, 3], [2, 4, 6]), 0);
  assert.ok((spectralFlux([1, 0, 0], [0, 0, 1]) ?? 0) > 0.9);
  assert.equal(spectralFlux(null, [1, 2]), null);
  assert.equal(spectralFlux([0, 0], [1, 2]), null);
});

/** 100ms 칸으로 만든 가짜 답변: 보통 말소리는 높이가 오르내리고 변화량이 크다 */
function speechFrames(n: number, seed = 1) {
  const pitches: (number | null)[] = [];
  const flux: (number | null)[] = [];
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 9301 + 49297) % 233280;
    const r = x / 233280;
    // 150~260Hz에서 칸마다 반음 이상 움직인다
    pitches.push(Math.round(150 + 110 * Math.abs(Math.sin(i * 1.3 + r))));
    flux.push(0.25 + 0.2 * r);
  }
  return { pitches, flux, voiced: new Array(n).fill(true) as boolean[] };
}

test('머뭇거림 소리: 높이가 고르고 변화량이 작은 0.5초 "음~"을 찾는다', () => {
  const s = speechFrames(40);
  // 2초 지점에 0.5초짜리 "음~" (120Hz 근처, 변화량 아주 작음)
  for (let i = 20; i < 25; i++) {
    s.pitches[i] = 120 + (i % 2);
    s.flux[i] = i === 20 ? 0.4 : 0.03;
  }
  const hits = detectFilledPauses({ intervalMs: 100, ...s });
  assert.deepEqual(hits, [{ startMs: 2000, durationMs: 500 }]);
});

test('머뭇거림 소리: 보통 말소리, 짧은 모음, 높이가 움직이는 끄는 말끝은 세지 않는다', () => {
  const plain = speechFrames(40, 7);
  assert.deepEqual(detectFilledPauses({ intervalMs: 100, ...plain }), []);

  // 0.2초만 고른 소리 (짧은 모음)
  const short = speechFrames(40, 3);
  for (let i = 10; i < 12; i++) {
    short.pitches[i] = 130;
    short.flux[i] = 0.02;
  }
  assert.deepEqual(detectFilledPauses({ intervalMs: 100, ...short }), []);

  // 높이가 한 칸에 반음 넘게 내려가며 끄는 말끝 ("했습니다아~")
  const fall = speechFrames(40, 5);
  for (let i = 30; i < 36; i++) {
    fall.pitches[i] = Math.round(200 * 2 ** (-(i - 30) * 0.8 / 12));
    fall.flux[i] = 0.03;
  }
  assert.deepEqual(detectFilledPauses({ intervalMs: 100, ...fall }), []);

  // 높이는 고르지만 입 모양이 바뀌는 말소리 (변화량이 보통 수준)
  const busy = speechFrames(40, 9);
  for (let i = 15; i < 20; i++) {
    busy.pitches[i] = 140;
    busy.flux[i] = 0.3;
  }
  assert.deepEqual(detectFilledPauses({ intervalMs: 100, ...busy }), []);
});

test('머뭇거림 소리: 말한 칸이 1초도 안 되면 비교할 기준이 없어 세지 않는다', () => {
  const s = { pitches: [120, 120, 120, 120, 120], flux: [0.4, 0.01, 0.01, 0.01, 0.01], voiced: [true, true, true, true, true] };
  assert.deepEqual(detectFilledPauses({ intervalMs: 100, ...s }), []);
});

test('받아쓰기 낱말: 쉼표를 빼고 겹친 것을 지워 30개까지, 헤더에 넣게 인코딩한다', () => {
  assert.equal(encodeKeyterms(undefined), '');
  assert.equal(decodeURIComponent(encodeKeyterms(['토스', ' Kotlin ', '토스', 'A,B', ''])), '토스,Kotlin,A B');
  const many = Array.from({ length: 40 }, (_, i) => `t${i}`);
  assert.equal(decodeURIComponent(encodeKeyterms(many)).split(',').length, 30);
  assert.match(encodeKeyterms(['데이터 분석']), /^[\x20-\x7e]+$/);
});

test('단어 시각: 예전 서버(초), 새 서버(ms 표시나 startMs) 모두 ms로 맞춘다', () => {
  assert.deepEqual(wordTimesMs([{ start: 0.5, end: 1.2 }]), [{ startMs: 500, endMs: 1200 }]);
  assert.deepEqual(wordTimesMs([{ start: 500, end: 1200 }], 'ms'), [{ startMs: 500, endMs: 1200 }]);
  assert.deepEqual(wordTimesMs([{ start: 500, end: 1200 }]), [{ startMs: 500, endMs: 1200 }]);
  assert.deepEqual(wordTimesMs([{ startMs: 30, endMs: 80, start: 9, end: 9 }]), [{ startMs: 30, endMs: 80 }]);
});
