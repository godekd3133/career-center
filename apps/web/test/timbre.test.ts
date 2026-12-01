import { test } from 'node:test';
import assert from 'node:assert/strict';
import Meyda from 'meyda';
import { addCycles, emptyCycles, jitterShimmer, summarizeTremor } from '@cc/core';
import { timbreOf } from '../src/lib/timbre.ts';
import { TremorMeter } from '../src/lib/tremor.ts';

/** 녹음기와 같은 크기의 표본(48kHz에서 2048칸, 약 43ms)으로 Meyda 음색을 잰다 */
const SR = 48000;
const N = 2048;

function rng(seed = 5) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const sine = (hz: number, n = N, amp = 0.3) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
const whiteNoise = (n = N, seed = 5) => {
  const r = rng(seed);
  return Float32Array.from({ length: n }, () => (r() * 2 - 1) * 0.3);
};

test('백색 잡음은 사인파보다 평탄도(숨소리 섞임)와 영교차율이 훨씬 크다', () => {
  const tone = timbreOf(Meyda, sine(200), SR);
  const hiss = timbreOf(Meyda, whiteNoise(), SR);
  assert.ok(tone && hiss);
  assert.ok(tone.flatness < 0.05, `사인파 평탄도 ${tone.flatness}`);
  assert.ok(hiss.flatness > 0.4, `잡음 평탄도 ${hiss.flatness}`);
  assert.ok(hiss.zcr > tone.zcr * 10);
});

test('밝기(스펙트럼 중심)는 Hz로 바뀌고 높은 소리일수록 크다', () => {
  const low = timbreOf(Meyda, sine(300), SR)!;
  const high = timbreOf(Meyda, sine(3000), SR)!;
  assert.ok(Math.abs(low.centroidHz - 300) < 150, `낮은 소리 중심 ${low.centroidHz}Hz`);
  assert.ok(Math.abs(high.centroidHz - 3000) < 300, `높은 소리 중심 ${high.centroidHz}Hz`);
  // 사인파에 잡음을 섞으면 밝기와 평탄도가 함께 올라간다
  const hiss = whiteNoise();
  const breathy = sine(300).map((x, i) => x + hiss[i] * 0.5);
  const b = timbreOf(Meyda, breathy, SR)!;
  assert.ok(b.centroidHz > low.centroidHz && b.flatness > low.flatness);
});

test('완전히 조용한 표본은 음색을 만들지 않는다', () => {
  assert.equal(timbreOf(Meyda, new Float32Array(N), SR), null);
});

/** 한 주기씩 이어 붙인 합성 목소리 (주기 길이를 ±jitter만큼 흔든다) */
function voice(sec: number, f0: number, jitter = 0, sr = SR) {
  const r = rng(9);
  const out = new Float32Array(Math.round(sec * sr));
  let n = 0;
  while (n < out.length) {
    const T = (sr / f0) * (1 + (r() * 2 - 1) * jitter);
    for (let k = 0; k < T && n < out.length; k++, n++) out[n] = 0.3 * Math.sin((2 * Math.PI * k) / T);
  }
  return out;
}

/** AudioWorklet처럼 128표본씩 넣는다 */
function feed(sig: Float32Array, sr = SR) {
  const m = new TremorMeter(sr);
  for (let i = 0; i < sig.length; i += 128) m.push(sig.subarray(i, i + 128));
  return m;
}

test('떨림 재기는 20ms 간격으로 구간을 만들고 시각을 맞게 찍는다', () => {
  const m = feed(voice(2, 150));
  assert.equal(m.hop, 960);
  // 뒤쪽 여유만큼 늦게 나오므로 2초어치(100개)보다 조금 적다
  assert.ok(m.frames.length > 80 && m.frames.length <= 100, `구간 ${m.frames.length}개`);
  assert.equal(m.frames[1].atMs - m.frames[0].atMs, 20);
  assert.ok(m.frames.every((f) => Math.abs(f.f0Hz - 150) <= 2));
});

test('떨리는 목소리는 고른 목소리보다 jitter가 크게 나온다 (pitchy 높이로 주기를 찾는다)', () => {
  const total = (m: TremorMeter) => jitterShimmer(m.frames.reduce(addCycles, emptyCycles()));
  const steady = total(feed(voice(3, 150)));
  const shaky = total(feed(voice(3, 150, 0.03)));
  assert.ok(steady.jitterPct! < 0.05, `고른 목소리 ${steady.jitterPct}%`);
  assert.ok(shaky.jitterPct! > 0.5, `떨리는 목소리 ${shaky.jitterPct}%`);
  assert.ok(summarizeTremor(feed(voice(3, 150, 0.03)).frames));
});

test('44.1kHz 기기에서도 간격을 샘플레이트로 잡는다', () => {
  const m = feed(voice(1.5, 120, 0, 44100), 44100);
  assert.equal(m.hop, 882);
  assert.ok(m.frames.length > 50);
});

test('백색 잡음에서는 높이가 잡히지 않아 떨림 구간이 없다', () => {
  const m = feed(whiteNoise(SR * 2, 3));
  assert.equal(m.frames.length, 0);
});

test('빠진 표본이 있으면 쌓인 소리를 버리고 새로 시작한다', () => {
  const m = new TremorMeter(SR);
  const sig = voice(1, 150);
  m.push(sig.subarray(0, 4800), 0);
  m.push(sig.subarray(4800, 9600), 20000);
  // 앞 조각은 0.1초 안의 구간만, 뒤 조각은 표본 20000(약 0.417초)부터 센다. 두 조각을 이어 붙인 구간은 없다
  assert.ok(m.frames.length > 0);
  assert.ok(m.frames.every((f) => f.atMs < 100 || f.atMs >= 416), m.frames.map((f) => f.atMs).join(','));
});
