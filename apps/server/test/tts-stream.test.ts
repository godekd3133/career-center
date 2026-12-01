import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-tts-stream-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'TTS_ENGINE', 'ELEVENLABS_TTS_MODEL', 'OPENROUTER_TTS_MODEL', 'CC_STT_PREFER', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT', 'CC_TEST_PURCHASE']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { grant, planState, ttsMicros, verifyPass, MICROS_PER_TOKEN } = await import('../src/plan.ts');

let server: Server;
let base = '';
const realFetch = globalThis.fetch;
let outside: { url: string; body: Record<string, unknown> }[] = [];
/** 음성 회사가 두 번째 조각을 보내도 되는지 (테스트가 정한다) */
let release: () => void = () => undefined;
let upstreamDone = false;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(base)) return realFetch(input, init);
    outside.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
    // 첫 조각을 보내고, 테스트가 풀어 줄 때까지 다음 조각을 붙잡는다
    const gate = new Promise<void>((r) => (release = r));
    upstreamDone = false;
    const body = new ReadableStream<Uint8Array>({
      async start(c) {
        c.enqueue(new Uint8Array(1500).fill(1));
        await gate;
        c.enqueue(new Uint8Array(1500).fill(2));
        upstreamDone = true;
        c.close();
      },
    });
    return new Response(body, { headers: { 'content-type': 'audio/mpeg' } });
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});
beforeEach(() => {
  outside = [];
});

/** 사람 같은 목소리는 구독자만 쓴다. 라이트를 산 이용권 */
async function newPass() {
  const pass = (await (await realFetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass as string;
  const id = (await verifyPass(pass))!;
  await grant(id, 'lite', `test-${id}`);
  return { pass, id };
}
const usedMicros = async (id: string) => (await planState(id)).usedTokens * MICROS_PER_TOKEN;
const tts = (text: string, pass: string) => realFetch(`${base}/api/voice/tts`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cc-pass': pass }, body: JSON.stringify({ text }) });

test('ElevenLabs 읽어주기: /stream 주소와 Flash 모델로, 받는 대로 화면에 흘려 보내고 다 받으면 캐시한다', async () => {
  process.env.ELEVENLABS_API_KEY = 'k';
  const { pass, id } = await newPass();
  const text = '방금 말씀하신 87번은 어떻게 세셨어요?';
  const res = await tts(text, pass);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.match(outside[0].url, /\/v1\/text-to-speech\/[^/]+\/stream\?/);
  assert.equal(outside[0].body.model_id, 'eleven_flash_v2_5');
  assert.equal(outside[0].body.language_code, 'ko');
  // 음성 회사가 아직 다 보내지 않았는데 첫 조각이 화면에 온다
  const reader = res.body!.getReader();
  const first = await reader.read();
  assert.ok(first.value && first.value.length > 0);
  assert.equal(upstreamDone, false, '첫 조각은 다 받기 전에 온다');
  release();
  let total = first.value!.length;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
  }
  assert.equal(total, 3000);
  // 값은 Flash 가격으로 한 번만
  const after1 = await usedMicros(id);
  const price = ttsMicros('elevenlabs-flash', text.length);
  assert.ok(after1 >= price && after1 < price + MICROS_PER_TOKEN, `Flash 값만큼 (${after1}, ${price})`);
  assert.ok(price < ttsMicros('elevenlabs', text.length), 'Flash는 다국어 모델보다 싸다');

  // 캐시가 써질 때까지 잠깐 기다린다 (응답을 끝낸 뒤 파일 이름을 바꾼다)
  await new Promise((r) => setTimeout(r, 50));
  const files = await readdir(join(process.env.CC_DATA_HOME!, 'tts'));
  assert.equal(files.filter((f) => f.endsWith('.mp3')).length, 1);
  assert.equal(files.filter((f) => f.endsWith('.part')).length, 0, '임시 파일은 남지 않는다');

  const again = await tts(text, pass);
  assert.equal(again.status, 200);
  assert.equal((await again.arrayBuffer()).byteLength, 3000);
  assert.equal(outside.length, 1, '같은 문장은 캐시에서 꺼낸다');
  assert.equal(await usedMicros(id), after1, '캐시는 0');
});

test('ElevenLabs 모델은 환경 변수로 바꾼다', async () => {
  process.env.ELEVENLABS_API_KEY = 'k';
  process.env.ELEVENLABS_TTS_MODEL = 'eleven_multilingual_v2';
  try {
    const { pass, id } = await newPass();
    const text = '그때 팀에서 맡은 일은 뭐였어요?';
    const res = await tts(text, pass);
    release();
    await res.arrayBuffer();
    assert.equal(outside[0].body.model_id, 'eleven_multilingual_v2');
    assert.equal(outside[0].body.language_code, undefined, '다국어 모델은 말을 정해 주지 않는다');
    const used = await usedMicros(id);
    assert.ok(used >= ttsMicros('elevenlabs', text.length), '다국어 모델은 예전 값');
  } finally {
    process.env.ELEVENLABS_TTS_MODEL = '';
  }
});

test('화면이 중간에 끊으면 캐시에 반쪽 소리를 남기지 않는다', async () => {
  process.env.ELEVENLABS_API_KEY = 'k';
  const { pass } = await newPass();
  const text = '끊어 볼 문장이에요.';
  const ctrl = new AbortController();
  const res = await realFetch(`${base}/api/voice/tts`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-cc-pass': pass }, body: JSON.stringify({ text }), signal: ctrl.signal });
  const reader = res.body!.getReader();
  await reader.read();
  ctrl.abort();
  await new Promise((r) => setTimeout(r, 50));
  release();
  await new Promise((r) => setTimeout(r, 50));
  const files = await readdir(join(process.env.CC_DATA_HOME!, 'tts'));
  assert.equal(files.filter((f) => f.endsWith('.part')).length, 0);
  // 다시 부르면 캐시가 없어 음성 회사를 다시 부른다
  outside = [];
  const again = await tts(text, pass);
  release();
  await again.arrayBuffer();
  assert.equal(outside.length, 1);
});
