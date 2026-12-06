import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanWhisperText, dropRepeatedTail, groupForWhisper, groupWords, localSttModel, readWav, splitSpeech, spreadWords, stripTag, type SherpaVad } from '../src/local-speech.ts';

function wav(samples: number[], sampleRate = 16000, channels = 1): Buffer {
  const data = Buffer.alloc(samples.length * 2 * channels);
  samples.forEach((s, i) => {
    for (let c = 0; c < channels; c++) data.writeInt16LE(Math.round(s * 32767), (i * channels + c) * 2);
  });
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2 * channels, 28);
  h.writeUInt16LE(2 * channels, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

test('16비트 WAV를 실수로 읽고, 여러 채널이면 첫 채널만 쓴다', () => {
  const r = readWav(wav([0, 0.5, -0.5], 16000, 2));
  assert.equal(r.sampleRate, 16000);
  assert.equal(r.samples.length, 3);
  assert.ok(Math.abs(r.samples[1] - 0.5) < 0.001);
  assert.throws(() => readWav(Buffer.from('not a wav file at all, really')));
});

test('조각을 낱말로 묶고, 쉼이 있으면 낱말 사이 간격으로 남긴다', () => {
  // sherpa-onnx 한국어 모델이 실제로 낸 꼴: 빈칸으로 시작하는 조각이 새 낱말
  const tokens = [' 응', '처', '는', ' 어', ',', ' 지', '난', ' 프로', '젝', '트', '에서'];
  const ts = [0.04, 0.2, 0.32, 0.52, 0.6, 0.72, 0.84, 3.04, 3.28, 3.48, 3.64];
  const words = groupWords(tokens, ts, 5);
  assert.deepEqual(
    words.map((w) => w.text),
    ['응처는', '어,', '지난', '프로젝트에서'],
  );
  // "지난" 끝(0.84+0.25)과 "프로젝트에서" 시작(3.04) 사이가 2초 가까이 빈다
  assert.equal(words[2].end, 1.09);
  assert.equal(words[3].start, 3.04);
  // 앞 낱말 끝은 다음 낱말 시작을 넘지 않는다
  assert.ok(words[0].end <= words[1].start);
  assert.ok(words[3].end <= 5);
});

test('말소리 구간 찾기가 낸 조각을 녹음 위치와 함께 차례로 모은다', () => {
  // 0이 아닌 소리가 이어진 곳을 한 조각으로 보는 가짜 VAD (sherpa-onnx Vad와 같은 모양)
  const queue: { start: number; samples: Float32Array }[] = [];
  let at = 0;
  let cur: number[] | null = null;
  let curStart = 0;
  const close = () => {
    if (cur) queue.push({ start: curStart, samples: Float32Array.from(cur) });
    cur = null;
  };
  const vad: SherpaVad = {
    acceptWaveform(w) {
      for (const v of w) {
        if (v !== 0) {
          if (!cur) {
            cur = [];
            curStart = at;
          }
          cur.push(v);
        } else close();
        at++;
      }
    },
    isEmpty: () => !queue.length,
    front: () => queue[0],
    pop: () => void queue.shift(),
    flush: close,
  };
  const samples = new Float32Array(3000);
  samples.fill(0.1, 100, 700);
  samples.fill(0.2, 1500, 3000); // 끝까지 이어진 말은 flush로 나온다
  const pieces = splitSpeech(vad, samples);
  assert.deepEqual(
    pieces.map((p) => [p.start, p.samples.length]),
    [
      [100, 600],
      [1500, 1500],
    ],
  );
});

test('받아쓰기 모델 고르기: 정하지 않으면 Whisper 모델이 있을 때 whisper, 없으면 zipformer', () => {
  const before = { model: process.env.CC_STT_MODEL, dir: process.env.CC_MODELS_DIR };
  const models = mkdtempSync(join(tmpdir(), 'cc-models-'));
  try {
    process.env.CC_MODELS_DIR = models;
    delete process.env.CC_STT_MODEL;
    assert.equal(localSttModel(), 'zipformer');
    mkdirSync(join(models, 'whisper-turbo'));
    for (const f of ['encoder.int8.onnx', 'decoder.int8.onnx']) writeFileSync(join(models, 'whisper-turbo', f), '');
    // 파일이 하나라도 없으면 whisper를 고르지 않는다
    assert.equal(localSttModel(), 'zipformer');
    writeFileSync(join(models, 'whisper-turbo', 'tokens.txt'), '');
    assert.equal(localSttModel(), 'whisper');
    process.env.CC_STT_MODEL = 'zipformer';
    assert.equal(localSttModel(), 'zipformer');
    process.env.CC_STT_MODEL = 'sensevoice';
    assert.equal(localSttModel(), 'sensevoice');
    process.env.CC_STT_MODEL = 'nope';
    assert.equal(localSttModel(), 'whisper');
  } finally {
    for (const [k, v] of [['CC_STT_MODEL', before.model], ['CC_MODELS_DIR', before.dir]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('Whisper 낱말 시간: 말소리 구간들에 글자 수대로 나눠 놓고, 구간 사이 쉼은 남긴다', () => {
  const words = spreadWords('음, 저는 개발자입니다.', [
    { start: 1, end: 2 },
    { start: 4, end: 5 },
  ]);
  assert.deepEqual(
    words.map((w) => w.text),
    ['음,', '저는', '개발자입니다.'],
  );
  // 글자 수 1, 2, 6 → 말한 2초를 1:2:6으로
  assert.equal(words[0].start, 1);
  assert.equal(words[1].start, 1.22);
  assert.equal(words[1].end, 1.67);
  // 셋째 낱말은 첫 구간 끝에서 시작해 둘째 구간을 지나 끝난다
  assert.equal(words[2].end, 5);
  assert.ok(words.every((w) => w.end >= w.start));
  assert.deepEqual(spreadWords('', [{ start: 0, end: 1 }]), []);
  assert.deepEqual(spreadWords('안녕', []), []);
});

test('Whisper 묶음: 말소리 구간을 25초 안에서 잇는다', () => {
  const sr = 10;
  const groups = groupForWhisper(
    [
      { from: 0, to: 50 },
      { from: 60, to: 200 },
      { from: 210, to: 260 },
      { from: 270, to: 600 },
    ],
    sr,
  );
  assert.deepEqual(
    groups.map((g) => [g.from, g.to, g.parts.length]),
    [
      [0, 200, 2],
      [210, 260, 1],
      [270, 600, 1],
    ],
  );
});

test('Whisper 글 다듬기: 지어낸 꼬리말과 앞말을 되풀이한 꼬리를 뗀다', () => {
  assert.equal(cleanWhisperText('시청해 주셔서 감사합니다.'), '');
  assert.equal(cleanWhisperText('감사합니다.'), '감사합니다.');
  assert.equal(dropRepeatedTail('그 마지막으로 음 저는 꾸준히 배우는 사람입니다. 음 저는 꾸준히 배'), '그 마지막으로 음 저는 꾸준히 배우는 사람입니다.');
  assert.equal(dropRepeatedTail('예약 서비스였습니다. 사용자 1200명이 쓰는 예약 서비스였습니다. 사용자 1200명이 쓰는'), '예약 서비스였습니다. 사용자 1200명이 쓰는 예약 서비스였습니다.');
  // 문장부호로 끝났거나, 앞에 없는 말이면 그대로
  assert.equal(dropRepeatedTail('저는 개발자입니다. 저는 개발자입니다.'), '저는 개발자입니다. 저는 개발자입니다.');
  assert.equal(dropRepeatedTail('저는 개발자입니다. 그래서 지원했어요'), '저는 개발자입니다. 그래서 지원했어요');
  assert.equal(dropRepeatedTail('저는 개발자입니다. 저는'), '저는 개발자입니다. 저는');
});

test('SenseVoice 표시에서 꺾쇠를 벗긴다', () => {
  assert.equal(stripTag('<|HAPPY|>'), 'HAPPY');
  assert.equal(stripTag('<|ko|>'), 'ko');
  assert.equal(stripTag(''), '');
  assert.equal(stripTag(undefined), '');
});

test('SenseVoice 낱말 조각: 빈칸만 있는 조각 다음은 새 낱말, 숫자 조각과 문장부호는 앞에 붙는다', () => {
  // sherpa-onnx SenseVoice가 실제로 낸 모양
  const tokens = [' 프로젝트', ' ', '에서', ' ', '1', '2', '0', '0', ' 명', '.'];
  const words = groupWords(tokens, [0, 0.5, 0.6, 1, 1.1, 1.2, 1.3, 1.4, 1.6, 1.8], 2);
  assert.deepEqual(
    words.map((w) => w.text),
    ['프로젝트', '에서', '1200', '명.'],
  );
});
