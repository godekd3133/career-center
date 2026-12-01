import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, answerCut, answerTimeModeOf, cutToastBody, fillersCount, listenOnlyAvailable, replayLabel, silenceStopOn, STRICT_OVERRIDE_NOTE, thinkSecOf } from '../src/index.ts';

test('답 시간: 보통은 1.5배, 넉넉히는 2배, 끄기는 저절로 끝내지 않는다', () => {
  assert.deepEqual(answerCut({ limitSec: 90, mode: 'normal' }), { maxMs: 135_000, ratio: 1.5, note: null });
  assert.deepEqual(answerCut({ limitSec: 90, mode: 'relaxed' }), { maxMs: 180_000, ratio: 2, note: null });
  assert.deepEqual(answerCut({ limitSec: 90, mode: 'off' }), { maxMs: null, ratio: null, note: null });
});

test('정확히 끊는 형식은 연습이라도 권장 시간에서 끊고, 답 시간을 껐으면 그 설정을 따르며 한 줄 알린다', () => {
  assert.equal(answerCut({ limitSec: 60, mode: 'normal', strict: true }).maxMs, 60_000);
  assert.equal(answerCut({ limitSec: 60, mode: 'relaxed', strict: true }).maxMs, 60_000);
  assert.equal(answerCut({ limitSec: 60, mode: 'normal', strict: true, strictSec: 45 }).maxMs, 45_000);
  const off = answerCut({ limitSec: 60, mode: 'off', strict: true });
  assert.equal(off.maxMs, null);
  assert.equal(off.note, STRICT_OVERRIDE_NOTE);
  assert.match(cutToastBody(answerCut({ limitSec: 60, mode: 'normal', strict: true })), /실제 면접처럼/);
  assert.match(cutToastBody(answerCut({ limitSec: 60, mode: 'relaxed' })), /2배/);
  assert.equal(cutToastBody(off), '');
});

test('저장된 값이 깨졌으면 기본값으로 읽는다', () => {
  assert.equal(answerTimeModeOf('relaxed'), 'relaxed');
  assert.equal(answerTimeModeOf('forever'), 'normal');
  assert.equal(answerTimeModeOf(undefined), 'normal');
  assert.equal(thinkSecOf(15), 15);
  assert.equal(thinkSecOf(30), 30);
  assert.equal(thinkSecOf(7), 5);
  assert.equal(thinkSecOf('15'), 5);
});

test('말이 멈추면 넘어가기: 답 시간을 켜 둔 동안은 늘, 껐으면 고른 대로', () => {
  assert.equal(silenceStopOn('normal', false), true);
  assert.equal(silenceStopOn('off', true), true);
  assert.equal(silenceStopOn('off', false), false);
});

test('질문 듣기만 하기는 소리를 끄면 쓸 수 없고, 다시 들은 횟수는 한 번 이상일 때만 남긴다', () => {
  assert.equal(listenOnlyAvailable(true), true);
  assert.equal(listenOnlyAvailable(false), false);
  assert.equal(replayLabel(undefined), null);
  assert.equal(replayLabel(0), null);
  assert.equal(replayLabel(2), '질문을 2번 다시 들었어요');
});

test('말 막힘과 되풀이 빼기: 말버릇, 되풀이, 끊김, 첫마디 시간을 세지 않고 점수도 깎지 않는다', () => {
  const input = {
    transcript: '음 저는 어 제 제가 팀에서 음 일정을 맡아서 어 마감을 이틀 앞당겼습니다 음 그래서 어 결과가 좋았습니다',
    rawTranscript: '음 저는 어 제 제가 팀에서 음 일정을 맡아서 어 마감을 이틀 앞당겼습니다 음 그래서 어 결과가 좋았습니다',
    durationMs: 30_000,
    timeLimitSec: 60,
    verbatim: true,
    pauses: [
      { startMs: 0, durationMs: 6000 },
      { startMs: 8000, durationMs: 3000 },
      { startMs: 15000, durationMs: 3200 },
    ],
  };
  const plain = analyzeSpeech(input);
  const exempt = analyzeSpeech({ ...input, fluencyExempt: true });
  assert.ok(plain.fillerTotal > 0 && plain.longPauses > 0);
  assert.equal(exempt.fluencyExempt, true);
  assert.equal(exempt.fillerTotal, 0);
  assert.deepEqual(exempt.repetitions, []);
  assert.equal(exempt.longPauses, 0);
  assert.equal(exempt.shortPauses, 0);
  assert.equal(exempt.startLatencySec, 0);
  assert.ok(exempt.deliveryScore > plain.deliveryScore);
  assert.ok(!exempt.notes.some((n) => /말버릇|되풀이|멈춘|머뭇|첫마디/.test(n)));
  assert.equal(plain.fluencyExempt, undefined);
  // 말버릇 비교에서도 뺀다
  assert.equal(fillersCount({ metrics: exempt }), false);
  assert.equal(fillersCount({ metrics: plain }), true);
});

test('영어 답에도 말 막힘과 되풀이 빼기가 그대로 든다', () => {
  const m = analyzeSpeech({ transcript: 'um I I led the team and uh we shipped it two days early um', durationMs: 20_000, timeLimitSec: 60, verbatim: true, lang: 'en', fluencyExempt: true, pauses: [{ startMs: 5000, durationMs: 3000 }] });
  assert.equal(m.fluencyExempt, true);
  assert.equal(m.fillerTotal, 0);
  assert.equal(m.longPauses, 0);
});
