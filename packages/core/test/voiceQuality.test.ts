import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProsody, type ProsodyTrack } from '../src/prosody.ts';
import { analyzeVoice, shakySpans, voiceNotes, voiceRows, type VoiceData } from '../src/voiceData.ts';
import { jitterShimmer, measureCycles, summarizeTremor, tremorRoseLate, tremorSpikes, type CycleFrame } from '../src/voiceQuality.ts';

const SR = 48000;

/** 늘 같은 값이 나오는 난수 (테스트가 흔들리지 않게) */
function rng(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * 합성 목소리: 한 주기씩 이어 붙인다. jitter는 주기 길이를, shimmer는 주기 크기를 ±비율만큼 무작위로 흔든다.
 * 배음 하나를 더해 사인파보다 목소리에 가까운 모양으로 만든다
 */
function voice(sec: number, f0: number, jitter = 0, shimmer = 0, seed = 7): Float32Array {
  const r = rng(seed);
  const out = new Float32Array(Math.round(sec * SR));
  let n = 0;
  while (n < out.length) {
    const T = (SR / f0) * (1 + (r() * 2 - 1) * jitter);
    const A = 0.3 * (1 + (r() * 2 - 1) * shimmer);
    for (let k = 0; k < T && n < out.length; k++, n++) {
      const ph = k / T;
      out[n] = A * (Math.sin(2 * Math.PI * ph) + 0.4 * Math.sin(4 * Math.PI * ph + 0.5));
    }
  }
  return out;
}

const noise = (sec: number) => {
  const r = rng(3);
  return Float32Array.from({ length: Math.round(sec * SR) }, () => (r() * 2 - 1) * 0.3);
};

test('고른 사인파는 jitter와 shimmer가 거의 0이다', () => {
  const s = measureCycles(voice(1, 150), SR, 150);
  const js = jitterShimmer(s);
  assert.ok(s.periodPairs > 100);
  assert.ok(js.jitterPct !== null && js.jitterPct < 0.05, `jitter ${js.jitterPct}`);
  assert.ok(js.shimmerDb !== null && js.shimmerDb < 0.05, `shimmer ${js.shimmerDb}`);
});

test('주기 길이가 흔들리면 jitter가, 크기가 흔들리면 shimmer가 커진다', () => {
  const steady = jitterShimmer(measureCycles(voice(1, 150), SR, 150));
  const shaky = jitterShimmer(measureCycles(voice(1, 150, 0.03), SR, 150));
  const wobbly = jitterShimmer(measureCycles(voice(1, 150, 0, 0.15), SR, 150));
  assert.ok(shaky.jitterPct! > 0.5 && shaky.jitterPct! > steady.jitterPct! * 10, `jitter ${shaky.jitterPct}`);
  // 크기만 흔든 소리는 jitter가 거의 그대로다
  assert.ok(wobbly.jitterPct! < 0.1, `jitter ${wobbly.jitterPct}`);
  assert.ok(wobbly.shimmerDb! > 0.5 && wobbly.shimmerDb! > steady.shimmerDb! * 10, `shimmer ${wobbly.shimmerDb}`);
});

test('낮은 목소리(90Hz)도 주기 길이를 맞게 잰다', () => {
  const s = measureCycles(voice(1, 90), SR, 90);
  assert.ok(s.periods > 60);
  assert.ok(Math.abs(s.periodSum / s.periods - 1 / 90) < 1e-4);
});

test('백색 잡음에서는 주기를 찾지 못한다 (떨림 값을 만들지 않는다)', () => {
  const s = measureCycles(noise(1), SR, 150);
  assert.equal(s.periodPairs, 0);
  assert.deepEqual(jitterShimmer(s), { jitterPct: null, shimmerDb: null });
});

test('높이가 사람 목소리 범위를 벗어나면 재지 않는다', () => {
  assert.equal(measureCycles(voice(0.2, 150), SR, 40).periods, 0);
  assert.equal(measureCycles(voice(0.2, 150), SR, 900).periods, 0);
});

/** 20ms 구간을 시간 순서로 만든다. 앞쪽 frac만큼은 a, 나머지는 b 소리 */
function framesOf(sig: Float32Array, f0: number, hopMs = 20): CycleFrame[] {
  const hop = Math.round((SR * hopMs) / 1000);
  const frames: CycleFrame[] = [];
  for (let from = 0; from + hop < sig.length; from += hop) {
    const s = measureCycles(sig, SR, f0, from, from + hop);
    if (s.periods) frames.push({ atMs: Math.round(((from + hop / 2) / SR) * 1000), f0Hz: f0, ...s });
  }
  return frames;
}

function concat(...xs: Float32Array[]) {
  const out = new Float32Array(xs.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of xs) {
    out.set(x, at);
    at += x.length;
  }
  return out;
}

test('주기가 모자라면 떨림을 말하지 않는다', () => {
  assert.equal(summarizeTremor(framesOf(voice(1, 150), 150)), undefined);
  assert.equal(summarizeTremor(undefined), undefined);
  assert.equal(summarizeTremor([]), undefined);
});

test('답 끝으로 갈수록 떨리면 tremorRoseLate가 잡고, 고른 목소리는 잡지 않는다', () => {
  const steady = summarizeTremor(framesOf(voice(6, 150, 0.002, 0.01), 150));
  assert.ok(steady && steady.early && steady.late);
  assert.equal(tremorRoseLate(steady), false);
  const rising = summarizeTremor(framesOf(concat(voice(4, 150, 0.002, 0.01), voice(2, 150, 0.04, 0.2, 11)), 150));
  assert.ok(rising?.late && rising.early);
  assert.ok(rising.late.jitterPct > rising.early.jitterPct);
  assert.equal(tremorRoseLate(rising), true);
});

test('말하지 않은 칸(voiced=false)에 든 구간은 떨림에서 뺀다', () => {
  const frames = framesOf(voice(6, 150), 150);
  const silent = Array(60).fill(false);
  assert.equal(summarizeTremor(frames, silent, 100), undefined);
  assert.ok(summarizeTremor(frames, Array(60).fill(true), 100));
});

/** 말한 6초(앞 3초, 뒤 3초)와 쉼 1초. 음색과 떨림 칸을 붙인다 */
function richTrack(opts: { lateFlatness?: number; lateShaky?: boolean; quiet?: number } = {}): ProsodyTrack {
  const n = 70;
  const voiced = Array.from({ length: n }, (_, i) => i < 60);
  const sig = concat(voice(4, 150, 0.002, 0.01), opts.lateShaky ? voice(2, 150, 0.04, 0.2, 11) : voice(2, 150, 0.002, 0.01, 11));
  return {
    intervalMs: 100,
    levels: voiced.map((v) => (v ? 0.1 : opts.quiet ?? 0.002)),
    pitches: voiced.map((v) => (v ? 150 : null)),
    voiced,
    timbre: {
      centroidHz: voiced.map((v) => (v ? 900 : null)),
      flatness: voiced.map((v, i) => (v ? (i >= 40 ? opts.lateFlatness ?? 0.02 : 0.02) : null)),
      zcr: voiced.map((v) => (v ? 0.03 : null)),
      loudness: voiced.map((v) => (v ? 12 : null)),
    },
    cycles: framesOf(sig, 150),
  };
}

test('목소리 데이터에 음색과 떨림이 붙고, 새 녹음은 v 2다', () => {
  const v = analyzeVoice(richTrack())!;
  assert.equal(v.v, 2);
  assert.equal(v.timbre?.centroidHz, 900);
  assert.equal(v.timbre?.flatness, 0.02);
  assert.equal(v.timbre?.flatnessRatio, 1);
  assert.ok(v.tremor && v.tremor.pairs >= 300);
  assert.equal(v.tremor.roseLate, false);
  assert.deepEqual(voiceNotes(v), []);
});

test('끝에서 떨리면 짧은 안내 하나를 붙이고, AI 코치용 말투 값에도 담는다', () => {
  const t = richTrack({ lateShaky: true, lateFlatness: 0.06 });
  const v = analyzeVoice(t)!;
  assert.equal(v.tremor?.roseLate, true);
  const notes = voiceNotes(v);
  assert.ok(notes.some((x) => x.includes('답 끝으로 갈수록 목소리가 떨렸어요')));
  // 숨소리 안내는 떨림 안내와 겹치지 않게 하나만
  assert.ok(!notes.some((x) => x.includes('숨소리')));
  const p = analyzeProsody(t)!;
  assert.equal(p.lateTremor, true);
  assert.equal(typeof p.jitterPct, 'number');
  assert.equal(typeof p.shimmerDb, 'number');
});

test('뒤로 갈수록 평탄도가 커지면 숨소리 안내를 붙인다', () => {
  const v = analyzeVoice(richTrack({ lateFlatness: 0.06 }))!;
  assert.ok(v.timbre!.flatnessRatio >= 1.6);
  assert.ok(voiceNotes(v).some((x) => x.includes('숨소리가 많이 섞였어요')));
});

test('주변이 시끄러우면 떨림과 숨소리는 말하지 않는다 (잡음이 두 값을 키운다)', () => {
  const v = analyzeVoice(richTrack({ lateShaky: true, lateFlatness: 0.06, quiet: 0.03 }))!;
  assert.ok(v.loudness.snrDb !== null && v.loudness.snrDb < 15);
  const notes = voiceNotes(v);
  assert.ok(!notes.some((x) => x.includes('떨렸어요') || x.includes('숨소리')));
});

test('음색과 떨림 칸이 없는 녹음(예전 기록)도 그대로 읽힌다', () => {
  const t = richTrack();
  const v = analyzeVoice({ intervalMs: t.intervalMs, levels: t.levels, pitches: t.pitches, voiced: t.voiced })!;
  assert.equal(v.timbre, undefined);
  assert.equal(v.tremor, undefined);
  const p = analyzeProsody({ intervalMs: t.intervalMs, levels: t.levels, pitches: t.pitches, voiced: t.voiced })!;
  assert.equal('jitterPct' in p, false);
});

test('표 내보내기에 음색과 떨림 칸이 들어가고, 예전 답(v 1)은 비운다', () => {
  const now = analyzeVoice(richTrack())!;
  const { timbre: _t, tremor: _r, ...rest } = now;
  const old: VoiceData = { ...rest, v: 1 };
  const answer = (voice: VoiceData, id: string) => ({
    questionId: id,
    question: { text: '자기소개' },
    transcript: '',
    metrics: { durationSec: 7, syllablesPerMin: 300, fillerPerMin: 0, longPauses: 0, deliveryScore: 80, voice },
  });
  const rows = voiceRows([{ id: 's1', createdAt: '2026-12-01T00:00:00Z', target: { company: 'A', role: 'B' }, answers: [answer(now, 'q1'), answer(old, 'q2')] } as never]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].centroid_hz, 900);
  assert.equal(typeof rows[0].jitter_pct, 'number');
  assert.equal(rows[0].tremor_pairs, now.tremor!.pairs);
  assert.equal(rows[1].centroid_hz, null);
  assert.equal(rows[1].jitter_pct, null);
});

test('답 가운데서 떨림이 튄 곳을 그 시각으로 짚고, 고른 목소리에는 짚지 않는다', () => {
  assert.deepEqual(tremorSpikes(framesOf(voice(7, 150, 0.002, 0.01), 150)), []);
  const sig = concat(voice(3, 150, 0.002, 0.01), voice(1, 150, 0.04, 0.2, 11), voice(3, 150, 0.002, 0.01, 5));
  const spikes = tremorSpikes(framesOf(sig, 150));
  assert.equal(spikes.length, 1);
  // 떨린 1초(3~4초)와 겹치고, 앞뒤 고른 곳까지 크게 번지지 않는다
  assert.ok(spikes[0].startMs < 4000 && spikes[0].endMs > 3000);
  assert.ok(spikes[0].startMs >= 2000 && spikes[0].endMs <= 5000);
  assert.deepEqual(tremorSpikes(undefined), []);
});

test('떨린 곳은 목소리 데이터에 담기고, 시끄러운 녹음에서는 글에 칠하지 않는다', () => {
  const t = richTrack({ lateShaky: true });
  const v = analyzeVoice(t)!;
  assert.ok(v.tremor?.spikes && v.tremor.spikes.length > 0);
  assert.ok(v.tremor.spikes.every((s) => s.endMs > 3500));
  assert.deepEqual(shakySpans(v), v.tremor.spikes);
  assert.deepEqual(shakySpans(analyzeVoice(richTrack({ lateShaky: true, quiet: 0.03 }))), []);
  assert.deepEqual(shakySpans(undefined), []);
});
