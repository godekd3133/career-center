import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerBaseline, looksNervous, nervousSignals, pastVoices, tremorTrend } from '../src/nervous.ts';
import type { AnswerRecord, InterviewSession } from '../src/types.ts';
import type { VoiceData } from '../src/voiceData.ts';

/** 떨림과 높이만 채운 목소리 데이터 (조용한 녹음) */
const voice = (jitterPct: number, medianHz = 150, extra: Partial<NonNullable<VoiceData['tremor']>> = {}, snrDb = 30): VoiceData =>
  ({
    v: 2,
    intervalMs: 100,
    frames: 100,
    voicedSec: 8,
    voicedRatio: 0.8,
    pitchCoverage: 0.9,
    pitch: { medianHz, lowHz: medianHz - 20, highHz: medianHz + 30, rangeSt: 5, spreadSt: 2, driftSt: 0, moveStPerSec: 4, endsMeasured: 0, risingEnds: 0, fallingEnds: 0 },
    loudness: { medianDb: -20, rangeDb: 10, driftDb: 0, snrDb },
    rhythm: { phrases: 3, meanPhraseSec: 2, longestPhraseSec: 3, pauses: 2, meanPauseSec: 0.5 },
    contour: { binMs: 100, pitchSt: [], levelDb: [] },
    tremor: { pairs: 600, jitterPct, shimmerDb: 1, earlyJitterPct: jitterPct, lateJitterPct: jitterPct, earlyShimmerDb: 1, lateShimmerDb: 1, roseLate: false, ...extra },
  }) as VoiceData;

const answer = (id: string, m: { spm?: number; fpm?: number; v?: VoiceData; words?: boolean; typed?: boolean }): AnswerRecord =>
  ({
    questionId: id,
    question: { id, text: id },
    transcript: '답',
    rawTranscript: '답',
    segments: [],
    pauses: [],
    ...(m.typed ? { typed: true } : {}),
    metrics: { measured: true, wordsMeasured: m.words ?? true, syllablesPerMin: m.spm ?? 300, paceStatus: 'ok', fillerPerMin: m.fpm ?? 1, voice: m.v },
  }) as unknown as AnswerRecord;

const session = (id: string, createdAt: string, answers: AnswerRecord[]): InterviewSession => ({ id, createdAt, answers }) as unknown as InterviewSession;

test('평소 답은 이번 연습의 다른 질문과 그전 연습의 답에서 모으고, 나중 연습과 글 답은 뺀다', () => {
  const now = session('now', '2026-12-05', [answer('q1', {}), answer('q2', {}), answer('q2', { spm: 999 }), answer('q3', { typed: true })]);
  const old = session('old', '2026-12-01', [answer('o1', {}), answer('o2', {})]);
  const later = session('later', '2026-12-06', [answer('l1', {})]);
  const base = answerBaseline([old, now, later], now, now.answers[0]);
  assert.deepEqual(
    base.map((a) => a.questionId),
    ['q2', 'o2', 'o1'],
  );
  // 다시 답한 것(q2 두 번째)은 첫 답만
  assert.ok(!base.some((a) => a.metrics.syllablesPerMin === 999));
});

test('떨림이 지난 연습보다 줄면 down, 늘면 up, 지난 답이 모자라면 말하지 않는다', () => {
  const past = [voice(2), voice(2.1), voice(1.9)];
  assert.equal(tremorTrend(voice(1.2), past)?.change, 'down');
  assert.equal(tremorTrend(voice(2.8), past)?.change, 'up');
  assert.equal(tremorTrend(voice(2.05), past)?.change, 'same');
  assert.equal(tremorTrend(voice(1.2), past.slice(0, 2)), null);
  // 시끄러운 답은 견주지 않는다
  assert.equal(tremorTrend(voice(1.2, 150, {}, 5), past), null);
  assert.equal(tremorTrend(voice(1.2), [...past.slice(0, 2), voice(2, 150, {}, 5)]), null);
});

test('pastVoices는 이번보다 먼저 한 연습의 목소리 데이터만 최근 것부터 모은다', () => {
  const now = session('now', '2026-12-05', [answer('q1', { v: voice(9) })]);
  const a = session('a', '2026-12-01', [answer('a1', { v: voice(1) })]);
  const b = session('b', '2026-12-03', [answer('b1', { v: voice(2) }), answer('b2', {})]);
  assert.deepEqual(
    pastVoices([a, b, now], now).map((v) => v.tremor!.jitterPct),
    [2, 1],
  );
});

test('평소보다 말이 빨라지고 목소리가 떨리면 긴장 신호 둘이 잡힌다', () => {
  const base = [answer('b1', { spm: 300, v: voice(1.5) }), answer('b2', { spm: 310, v: voice(1.6) }), answer('b3', { spm: 290, v: voice(1.4) })];
  const sig = nervousSignals(answer('x', { spm: 370, v: voice(2.4) }), base);
  assert.deepEqual(
    sig.map((s) => s.kind),
    ['fast', 'shaky'],
  );
  assert.ok(looksNervous(sig));
  assert.match(sig[0].detail, /평소 300, 이번 370/);
});

test('평소와 비슷하면 아무 신호도 없고, 신호 하나만으로는 긴장했다고 하지 않는다', () => {
  const base = [answer('b1', { v: voice(1.5) }), answer('b2', { v: voice(1.6) }), answer('b3', { v: voice(1.4) })];
  assert.deepEqual(nervousSignals(answer('x', { v: voice(1.5) }), base), []);
  const one = nervousSignals(answer('x', { spm: 380, v: voice(1.5) }), base);
  assert.equal(one.length, 1);
  assert.equal(looksNervous(one), false);
});

test('군말이 늘고 목소리가 평소보다 높아진 것도 잡는다', () => {
  const base = [answer('b1', { fpm: 1, v: voice(1.5, 150) }), answer('b2', { fpm: 1.2, v: voice(1.5, 148) }), answer('b3', { fpm: 0.8, v: voice(1.5, 152) })];
  const sig = nervousSignals(answer('x', { fpm: 4, v: voice(1.5, 170) }), base);
  assert.deepEqual(
    sig.map((s) => s.kind),
    ['filler', 'high'],
  );
});

test('평소 답이 없으면 답 안에서 보이는 것만 본다 (끝에서 떨림, 뒤로 갈수록 높아짐)', () => {
  const v = voice(1.5, 150, { roseLate: true, earlyJitterPct: 1, lateJitterPct: 2.2 });
  v.pitch!.driftSt = 2.5;
  const sig = nervousSignals(answer('x', { v }), []);
  assert.deepEqual(
    sig.map((s) => s.kind),
    ['shaky', 'high'],
  );
  // 시끄러운 녹음은 떨림과 높이를 보지 않는다
  assert.deepEqual(nervousSignals(answer('x', { v: { ...v, loudness: { ...v.loudness, snrDb: 5 } } }), []), []);
});
