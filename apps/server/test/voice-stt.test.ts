import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 실제 키, 모델, 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-voice-stt-test-'));
const emptyModels = await mkdtemp(join(tmpdir(), 'cc-voice-stt-models-'));
process.env.CC_MODELS_DIR = emptyModels;
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'TTS_ENGINE', 'OPENROUTER_TTS_MODEL', 'CC_STT_PREFER', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT', 'CC_TEST_PURCHASE', 'OPENAI_STT_MODEL', 'ELEVENLABS_VOICE_ID', 'ELEVENLABS_TTS_MODEL']) process.env[k] = '';
process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { metered, sttMicros } = await import('../src/plan.ts');
const { parseKeyterms, segmentsFromWords, sttChain, transcribe, ttsCacheKey, ttsVoiceOf, openaiPrompt, audioExt } = await import('../src/voice.ts');
const { groupWords } = await import('../src/local-speech.ts');

type Call = { url: string; form: FormData | null; signal?: AbortSignal | null };
let calls: Call[] = [];
/** 주소마다 어떻게 답할지 */
let reply: (url: string, init?: RequestInit) => Promise<Response>;
const realFetch = globalThis.fetch;
let server: Server;
let base = '';

const elWords = [
  { text: '음', type: 'word', start: 0.2, end: 0.5 },
  { text: ' ', type: 'spacing', start: 0.5, end: 0.6 },
  { text: '저는', type: 'word', start: 0.6, end: 1.0 },
  { text: '백엔드', type: 'word', start: 2.4, end: 3.0 },
];
const okEleven = () => Response.json({ text: '음 저는 백엔드', words: elWords });
const okOpenai = () => Response.json({ text: '저는 백엔드', usage: { type: 'duration', seconds: 12 } });

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(base)) return realFetch(input, init);
    calls.push({ url, form: init?.body instanceof FormData ? init.body : null, signal: init?.signal });
    return reply(url, init);
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});
beforeEach(() => {
  calls = [];
  for (const k of ['ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'CC_STT_PREFER', 'OPENAI_STT_MODEL', 'CC_STT_TIMEOUT_MS']) process.env[k] = '';
  process.env.CC_MODELS_DIR = emptyModels;
  reply = async (url) => (url.includes('elevenlabs') ? okEleven() : okOpenai());
});

/** 받아쓰기 한 번에 센 값(마이크로달러)과 결과 */
async function run(mime = 'audio/webm', opts: Parameters<typeof transcribe>[4] = {}, bytes = 160_000) {
  let micros = 0;
  const out = await metered(() => transcribe(Buffer.alloc(bytes), mime, 'ko', undefined, opts), async (m) => {
    micros = m;
  });
  return { out, micros };
}

test('ElevenLabs가 실패하면 OpenAI로 넘어가고, 실제로 받아 적은 엔진 값만 센다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  process.env.OPENAI_API_KEY = 'oa';
  reply = async (url) => (url.includes('elevenlabs') ? new Response('down', { status: 500 }) : okOpenai());
  const { out, micros } = await run();
  assert.deepEqual(calls.map((c) => new URL(c.url).hostname), ['api.elevenlabs.io', 'api.openai.com']);
  assert.equal(out.engine, 'openai');
  assert.equal(out.verbatim, false, 'OpenAI는 말버릇을 지울 수 있어 말한 그대로로 보지 않는다');
  assert.deepEqual(out.words, []);
  assert.deepEqual(out.wordsMs, []);
  assert.equal(micros, sttMicros('openai', 12), 'OpenAI 12초 값만 (ElevenLabs는 세지 않는다)');
  assert.ok(calls.every((c) => c.signal), '바깥 받아쓰기는 모두 기다리는 시간이 있다');
});

test('바깥 받아쓰기가 정한 시간 안에 답하지 않으면 다음 엔진으로', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  process.env.OPENAI_API_KEY = 'oa';
  process.env.CC_STT_TIMEOUT_MS = '80';
  reply = (url, init) =>
    url.includes('elevenlabs')
      ? new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
      : Promise.resolve(okOpenai());
  const started = Date.now();
  const { out } = await run();
  assert.equal(out.engine, 'openai');
  assert.ok(Date.now() - started < 2000);
});

test('요청이 끊기면 다음 엔진으로 넘어가지 않고 멈춘다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  process.env.OPENAI_API_KEY = 'oa';
  const stop = new AbortController();
  reply = (_url, init) => {
    setTimeout(() => stop.abort(), 10);
    return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
  };
  await assert.rejects(run('audio/webm', { signal: stop.signal }), /멈췄어요/);
  assert.equal(calls.length, 1, 'OpenAI는 부르지 않는다');
});

test('엔진이 모두 실패하면 받아 적지 못했다고 알린다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  process.env.OPENAI_API_KEY = 'oa';
  reply = async () => new Response('down', { status: 503 });
  await assert.rejects(run(), /받아 적지 못했어요/);
  assert.equal(calls.length, 2);
});

test('ElevenLabs는 말한 그대로(verbatim)이고, 단어 시간과 구간을 밀리초로도 준다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  const { out, micros } = await run();
  assert.equal(out.engine, 'elevenlabs');
  assert.equal(out.verbatim, true);
  assert.deepEqual(out.words.map((w) => w.text), ['음', '저는', '백엔드'], '띄어쓰기 칸은 뺀다');
  assert.deepEqual(out.words[0], { text: '음', start: 0.2, end: 0.5 }, '예전 초 단위 모양 그대로');
  assert.deepEqual(out.wordsMs, [
    { text: '음', startMs: 200, endMs: 500 },
    { text: '저는', startMs: 600, endMs: 1000 },
    { text: '백엔드', startMs: 2400, endMs: 3000 },
  ]);
  assert.deepEqual(out.segments, [
    { startMs: 200, endMs: 1000 },
    { startMs: 2400, endMs: 3000 },
  ]);
  assert.ok(!('seconds' in out), '청구용 길이는 응답에 넣지 않는다');
  assert.equal(micros, sttMicros('elevenlabs', 10), '녹음 크기로 어림한 10초가 마지막 단어 끝(3초)보다 길다');
});

test('받아쓰기 힌트: ElevenLabs에는 keyterms로, OpenAI에는 안내 뒤에 붙인다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  await run('audio/webm', { keyterms: ['토스', '백엔드 개발자', 'Kotlin'] });
  const form = calls[0].form!;
  assert.deepEqual(form.getAll('keyterms'), ['토스', '백엔드 개발자', 'Kotlin']);
  assert.equal(form.get('no_verbatim'), 'false');
  assert.equal((form.get('file') as File).name, 'answer.webm');

  process.env.ELEVENLABS_API_KEY = '';
  process.env.OPENAI_API_KEY = 'oa';
  calls = [];
  await run('audio/mp4', { keyterms: ['토스', 'Kotlin'] });
  const prompt = String(calls[0].form!.get('prompt'));
  assert.ok(prompt.startsWith('면접 답변입니다.'), '말버릇을 지우지 말라는 안내는 그대로');
  assert.ok(prompt.endsWith('나올 수 있는 말: 토스, Kotlin'));
  assert.equal((calls[0].form!.get('file') as File).name, 'answer.m4a');
  assert.equal(calls[0].form!.get('response_format'), 'json', 'gpt-transcribe는 단어 시간을 주지 않는다');
  assert.equal(openaiPrompt('ko', []), openaiPrompt('ko', []).split(' 나올 수 있는 말')[0]);
});

test('whisper-1이면 단어 시간을 받아 같은 모양으로 돌려준다 (그래도 verbatim은 false)', async () => {
  process.env.OPENAI_API_KEY = 'oa';
  process.env.OPENAI_STT_MODEL = 'whisper-1';
  reply = async () =>
    Response.json({
      text: '저는 백엔드',
      duration: 20,
      words: [
        { word: '저는', start: 0.5, end: 0.9 },
        { word: '백엔드', start: 2.0, end: 2.6 },
      ],
      segments: [{ start: 0.4, end: 2.7 }],
    });
  const { out, micros } = await run();
  const form = calls[0].form!;
  assert.equal(form.get('response_format'), 'verbose_json');
  assert.deepEqual(form.getAll('timestamp_granularities[]'), ['word', 'segment']);
  assert.equal(out.verbatim, false);
  assert.deepEqual(out.wordsMs, [
    { text: '저는', startMs: 500, endMs: 900 },
    { text: '백엔드', startMs: 2000, endMs: 2600 },
  ]);
  assert.deepEqual(out.segments, [{ startMs: 400, endMs: 2700 }]);
  assert.equal(micros, sttMicros('openai', 20));
});

test('받아쓰기 힌트 읽기: URL 인코딩한 쉼표 목록, 30개, 낱말마다 40자, 같은 것은 한 번', () => {
  assert.deepEqual(parseKeyterms(encodeURIComponent('토스, 백엔드 개발자,토스,,  Kotlin ')), ['토스', '백엔드 개발자', 'Kotlin']);
  assert.deepEqual(parseKeyterms(['카카오', '네이버'], '카카오,LINE'), ['카카오', '네이버', 'LINE']);
  assert.equal(parseKeyterms(Array.from({ length: 50 }, (_, i) => `낱말${i}`).join(',')).length, 30);
  assert.equal(parseKeyterms('가'.repeat(80))[0].length, 40);
  assert.deepEqual(parseKeyterms(undefined, 42, null), []);
  assert.deepEqual(parseKeyterms('%E0%A4%A'), ['%E0%A4%A'], '깨진 인코딩은 그대로');
});

test('받아쓰기 엔진 순서: 정한 엔진 → 다른 바깥 엔진 → 서버 안 모델', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  process.env.OPENAI_API_KEY = 'oa';
  assert.deepEqual(sttChain('audio/wav'), ['elevenlabs', 'openai'], '모델이 없으면 서버 안 모델은 빠진다');

  const models = await mkdtemp(join(tmpdir(), 'cc-voice-stt-fake-'));
  await mkdir(join(models, 'sherpa-ko'));
  for (const f of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']) await writeFile(join(models, 'sherpa-ko', f), '');
  process.env.CC_MODELS_DIR = models;
  assert.deepEqual(sttChain('audio/wav'), ['elevenlabs', 'openai', 'local']);
  assert.deepEqual(sttChain('audio/wav', 'en'), ['elevenlabs', 'openai'], '서버 안 모델은 한국어만');
  process.env.CC_STT_PREFER = 'local';
  assert.deepEqual(sttChain('audio/wav'), ['local', 'elevenlabs', 'openai']);
  process.env.ELEVENLABS_API_KEY = '';
  process.env.CC_STT_PREFER = '';
  assert.deepEqual(sttChain('audio/wav'), ['openai', 'local']);
});

test('녹음 형식에 맞는 확장자로 보낸다', () => {
  assert.equal(audioExt('audio/webm;codecs=opus'), 'webm');
  assert.equal(audioExt('audio/mp4'), 'm4a');
  assert.equal(audioExt('audio/aac'), 'm4a');
  assert.equal(audioExt('audio/ogg;codecs=opus'), 'ogg');
  assert.equal(audioExt('audio/flac'), 'flac');
  assert.equal(audioExt('audio/wav'), 'wav');
});

test('읽어주기 캐시 열쇠: 엔진, 모델, 목소리 ID, 말투, 언어가 바뀌면 다른 열쇠', () => {
  const basePart = { provider: 'elevenlabs', model: 'eleven_multilingual_v2', voiceId: 'v1', style: 'warm', lang: 'ko', voice: 0, text: '자기소개 부탁드려요.' };
  const key = ttsCacheKey(basePart);
  for (const change of [{ provider: 'openai' }, { model: 'eleven_v3' }, { voiceId: 'v2' }, { style: 'pressure' }, { lang: 'en' }, { voice: 1 }, { text: '다른 문장' }])
    assert.notEqual(ttsCacheKey({ ...basePart, ...change }), key, JSON.stringify(change));
  assert.equal(ttsCacheKey({ ...basePart }), key);

  // 기본 목소리 ID를 바꾸면 열쇠에 들어가는 목소리도 바뀐다
  process.env.ELEVENLABS_VOICE_ID = 'voiceA';
  const a = ttsVoiceOf('elevenlabs', 'warm', 0);
  process.env.ELEVENLABS_VOICE_ID = 'voiceB';
  const b = ttsVoiceOf('elevenlabs', 'warm', 0);
  process.env.ELEVENLABS_VOICE_ID = '';
  assert.equal(a.voiceId, 'voiceA');
  assert.equal(b.voiceId, 'voiceB');
  assert.equal(ttsVoiceOf('openrouter', 'pressure', 0).voiceId, 'Alnilam', '압박 면접관은 단단한 목소리');
});

test('압박 말투로 읽어 달라고 할 수 있다', async () => {
  process.env.OPENAI_API_KEY = 'oa';
  let sent: { instructions?: string } = {};
  reply = async (_url, init) => {
    sent = JSON.parse(String(init?.body));
    return new Response(new Uint8Array(2000));
  };
  const pass = await paidPass();
  const res = await realFetch(`${base}/api/voice/tts`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cc-pass': pass }, body: JSON.stringify({ text: '그게 정말 최선이었나요?', style: 'pressure' }) });
  assert.equal(res.status, 200);
  assert.match(sent.instructions ?? '', /압박/);
});

test('받아쓰기 주소: 힌트 머리를 넘기고, 응답에 엔진과 verbatim이 있다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  const pass = await paidPass();
  const res = await realFetch(`${base}/api/voice/stt?keyterms=${encodeURIComponent('Kotlin')}`, {
    method: 'POST',
    headers: { 'content-type': 'audio/ogg;codecs=opus', 'x-cc-pass': pass, 'x-cc-keyterms': encodeURIComponent('토스,백엔드') },
    body: new Uint8Array(4000),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { engine: string; verbatim: boolean; wordsMs: unknown[]; segments: unknown[]; words: unknown[] };
  assert.equal(body.engine, 'elevenlabs');
  assert.equal(body.verbatim, true);
  assert.equal(body.words.length, 3);
  assert.equal(body.wordsMs.length, 3);
  assert.deepEqual(calls[0].form!.getAll('keyterms'), ['토스', '백엔드', 'Kotlin']);
});

test('받아쓰기 주소: 25MB까지 받고, 넘으면 한국어로 알린다', async () => {
  process.env.ELEVENLABS_API_KEY = 'el';
  const pass = await paidPass();
  const send = (bytes: number) => realFetch(`${base}/api/voice/stt`, { method: 'POST', headers: { 'content-type': 'audio/webm', 'x-cc-pass': pass }, body: new Uint8Array(bytes) });
  assert.equal((await send(6 * 1024 * 1024)).status, 200, '예전 5MB 상한을 넘는 긴 답도 받는다');
  const big = await send(26 * 1024 * 1024);
  assert.equal(big.status, 413);
  assert.match(((await big.json()) as { error: string }).error, /녹음이 너무 길어서/);
});

test('서버 안 받아쓰기: VAD 구간으로 낱말 끝을 다듬어 쉼이 실제와 맞는다', () => {
  const tokens = [' 저', '는', ' 음', ' 백', '엔', '드', ' 개발', '자']; // 저는 / 음 / 백엔드 / 개발자
  const ts = [0.1, 0.3, 1.2, 1.6, 1.8, 1.9, 4.0, 4.2];
  // 구간 1: 0~2.6초 (저는, 음, 백엔드), 구간 2: 3.9~5초 (개발자)
  const segments = [
    { start: 0, end: 2.6 },
    { start: 3.9, end: 5 },
  ];
  const words = groupWords(tokens, ts, 6, segments);
  assert.deepEqual(words.map((w) => w.text), ['저는', '음', '백엔드', '개발자']);
  // 같은 구간 안 낱말 사이는 0.4초 넘게 비지 않는다 (예전에는 0.55+→1.2로 0.65초 비었다)
  assert.ok(words[1].start - words[0].end <= 0.4 + 1e-9, `${words[0].end}`);
  assert.ok(words[2].start - words[1].end <= 0.4 + 1e-9);
  // 구간의 마지막 낱말은 구간 끝까지, 그 뒤 쉼은 구간 사이 쉼과 같다
  assert.equal(words[2].end, 2.6);
  assert.equal(words[3].end, 5);
  for (const w of words) assert.ok(w.end >= w.start);
  // 구간을 주지 않으면 예전처럼 마지막 조각 뒤 0.25초
  assert.equal(groupWords(tokens, ts, 6)[2].end, 2.15);
});

test('ElevenLabs 단어 묶음으로 만든 구간은 0.5초 넘게 빈 곳에서 나뉜다', () => {
  assert.deepEqual(segmentsFromWords([{ start: 0, end: 1 }, { start: 1.4, end: 2 }, { start: 3, end: 3.5 }]), [
    { startMs: 0, endMs: 2000 },
    { startMs: 3000, endMs: 3500 },
  ]);
});

test('서버 안 받아쓰기용: 압축 녹음을 16kHz WAV로 푼다 (ffmpeg가 있을 때)', async (t) => {
  const { canDecodeAudio, decodeToWav, readWav } = await import('../src/local-speech.ts');
  if (!canDecodeAudio()) return t.skip('ffmpeg 없음');
  const { spawnSync } = await import('node:child_process');
  // 1초짜리 소리를 ogg(opus)로 만든 뒤 다시 푼다
  const made = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'libopus', '-f', 'ogg', 'pipe:1'], { maxBuffer: 10 * 1024 * 1024 });
  if (made.status !== 0 || !made.stdout.length) return t.skip('opus 인코더 없음');
  const wav = await decodeToWav(made.stdout);
  const { samples, sampleRate } = readWav(wav);
  assert.equal(sampleRate, 16000);
  assert.ok(Math.abs(samples.length - 16000) < 1600, `${samples.length}`);
  await assert.rejects(decodeToWav(Buffer.from('not audio at all')));
});

/** 돈이 드는 목소리와 받아쓰기는 구독자만 쓴다. 라이트를 산 이용권 */
async function paidPass() {
  const { grant, verifyPass } = await import('../src/plan.ts');
  const pass = (await (await realFetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass as string;
  const id = (await verifyPass(pass))!;
  await grant(id, 'lite', `test-${id}`);
  return pass;
}
