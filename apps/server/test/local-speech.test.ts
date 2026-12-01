import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupWords, localSttModel, readWav, splitSpeech, stripTag, type SherpaVad } from '../src/local-speech.ts';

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

test('받아쓰기 모델 고르기: CC_STT_MODEL=sensevoice만 SenseVoice, 나머지는 zipformer', () => {
  const before = process.env.CC_STT_MODEL;
  try {
    delete process.env.CC_STT_MODEL;
    assert.equal(localSttModel(), 'zipformer');
    process.env.CC_STT_MODEL = 'sensevoice';
    assert.equal(localSttModel(), 'sensevoice');
    process.env.CC_STT_MODEL = 'whisper';
    assert.equal(localSttModel(), 'zipformer');
  } finally {
    if (before === undefined) delete process.env.CC_STT_MODEL;
    else process.env.CC_STT_MODEL = before;
  }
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
