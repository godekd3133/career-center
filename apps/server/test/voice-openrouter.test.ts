import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geminiVoice, sameWords, voiceStatus, wav } from '../src/voice.ts';

test('OpenRouter 읽어주기: 받아쓴 글이 원문과 거의 같을 때만 쓴다', () => {
  const q = '지우 님, 만나서 반가워요. 먼저 자기소개 부탁드려요.';
  assert.ok(sameWords(q, '지우님 만나서 반가워요 먼저 자기소개 부탁드려요'), '띄어쓰기와 문장부호는 보지 않는다');
  assert.ok(sameWords(q, '지우 님, 만나서 반가워요. 먼저 자기 소개 부탁드립니다.'), '끝말 하나쯤은 괜찮다');
  assert.ok(!sameWords(q, '네, 저는 마케팅을 공부하는 김지우입니다. 반갑습니다.'), '질문에 답해 버리면 버린다');
  assert.ok(!sameWords(q, ''), '빈 글은 버린다');
});

test('pcm16에 WAV 머리를 붙인다', () => {
  const out = wav(Buffer.alloc(48000), 24000);
  assert.equal(out.length, 44 + 48000);
  assert.equal(out.subarray(0, 4).toString(), 'RIFF');
  assert.equal(out.readUInt32LE(24), 24000);
  assert.equal(out.readUInt32LE(40), 48000);
});

test('읽어주기 엔진: 키가 있는 것 중 앞에서부터, TTS_ENGINE으로 고를 수 있다', () => {
  const keep = { ...process.env };
  try {
    delete process.env.ELEVENLABS_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.TTS_ENGINE;
    process.env.OPENROUTER_API_KEY = 'x';
    assert.equal(voiceStatus().tts, 'openrouter');
    process.env.OPENAI_API_KEY = 'y';
    assert.equal(voiceStatus().tts, 'openai');
    process.env.TTS_ENGINE = 'openrouter';
    assert.equal(voiceStatus().tts, 'openrouter', '더 싼 쪽으로 고정');
    process.env.TTS_ENGINE = 'elevenlabs';
    assert.equal(voiceStatus().tts, 'openai', '키가 없는 엔진을 고르면 무시한다');
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENAI_API_KEY;
    assert.equal(voiceStatus().tts, 'browser');
  } finally {
    process.env = keep;
  }
});

test('구글 목소리: 면접관 스타일마다, 다대일의 다른 면접관마다 다르다', () => {
  const keep = process.env.OPENROUTER_TTS_VOICES;
  try {
    delete process.env.OPENROUTER_TTS_VOICES;
    const main = ['warm', 'deep', 'poker'].map((s) => geminiVoice(s as 'warm', 0));
    assert.equal(new Set(main).size, 3, '스타일마다 다른 목소리');
    const panel = [0, 1, 2].map((i) => geminiVoice('warm', i));
    assert.equal(new Set(panel).size, 3, '다대일 면접관마다 다른 목소리');
    assert.ok(!main.includes(geminiVoice('warm', 1)), '다른 면접관은 스타일 목소리와 겹치지 않는다');
    process.env.OPENROUTER_TTS_VOICES = 'Aoede,Orus,Kore,Puck';
    assert.equal(geminiVoice('warm', 0), 'Aoede');
    assert.equal(geminiVoice('deep', 0), 'Orus');
    assert.equal(geminiVoice('warm', 3), 'Puck', '네 번째부터는 다른 사람들이 돌아가며');
  } finally {
    if (keep === undefined) delete process.env.OPENROUTER_TTS_VOICES;
    else process.env.OPENROUTER_TTS_VOICES = keep;
  }
});
