import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-voice-meter-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'TTS_ENGINE', 'OPENROUTER_TTS_MODEL', 'CC_STT_PREFER', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT', 'CC_TEST_PURCHASE']) process.env[k] = '';
process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
process.env.CC_FREE_WEEKLY_USD = '0.2';
process.env.CC_FREE_POOL_WEEKLY_USD = '20';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { chargeUsage, grant, interviewMicros, interviewVoiceMicros, planState, products, setCostModel, sttMicros, ttsMicros, verifyPass, MICROS_PER_TOKEN } = await import('../src/plan.ts');
const { recordedSeconds, voiceStatus } = await import('../src/voice.ts');

let server: Server;
let base = '';
const realFetch = globalThis.fetch;
/** 바깥 음성 회사로 간 요청 */
let outside: string[] = [];
/** OpenRouter 읽어주기로 보낸 요청 본문 */
const orBodies: { provider?: { data_collection?: string; ignore?: string[] } }[] = [];
let sttWords: { text: string; type: string; start: number; end: number }[] = [];

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // 바깥 음성 회사 대신 답한다
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(base)) return realFetch(input, init);
    outside.push(url);
    if (url.includes('openrouter') && init?.body) orBodies.push(JSON.parse(String(init.body)));
    if (url.endsWith('/audio/speech')) return new Response(new Uint8Array(9600));
    if (url.endsWith('/chat/completions')) {
      const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      const said = body.messages[1].content.match(/<대본>\n([\s\S]*)\n<\/대본>/)![1];
      const audio = Buffer.alloc(9600).toString('base64');
      const lines = [
        { choices: [{ delta: { audio: { data: audio, transcript: said } } }] },
        { choices: [], usage: { cost: 0.0042 } },
      ].map((d) => `data: ${JSON.stringify(d)}\n`);
      return new Response(lines.join('') + 'data: [DONE]\n');
    }
    if (url.includes('elevenlabs.io/v1/speech-to-text')) return Response.json({ text: '네 저는', words: sttWords });
    if (url.includes('elevenlabs.io/v1/text-to-speech')) return new Response(new Uint8Array(2000));
    throw new Error(`테스트가 모르는 주소: ${url}`);
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});
beforeEach(() => {
  outside = [];
  for (const k of ['OPENROUTER_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'TTS_ENGINE', 'OPENROUTER_TTS_MODEL', 'CC_STT_PREFER']) process.env[k] = '';
  setCostModel('deepseek/deepseek-v4.1-flash');
});

/** 사람 같은 목소리는 구독자만 쓰므로, 따로 말하지 않으면 라이트를 산 이용권으로 */
async function newPass(subscribe = true) {
  const pass = (await (await realFetch(`${base}/api/plan/pass`, { method: 'POST' })).json()).pass as string;
  const id = (await verifyPass(pass))!;
  if (subscribe) await grant(id, 'lite', `test-${id}`);
  return { pass, id };
}
async function tts(text: string, pass?: string) {
  const res = await realFetch(`${base}/api/voice/tts`, { method: 'POST', headers: { 'content-type': 'application/json', ...(pass ? { 'x-cc-pass': pass } : {}) }, body: JSON.stringify({ text }) });
  return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? ((await res.json()) as { code?: string }) : null };
}
async function stt(audio: Buffer, pass?: string) {
  const res = await realFetch(`${base}/api/voice/stt`, { method: 'POST', headers: { 'content-type': 'audio/webm', ...(pass ? { 'x-cc-pass': pass } : {}) }, body: new Uint8Array(audio) });
  return { status: res.status, body: (await res.json()) as { code?: string; text?: string } };
}
/** 이번 주 쓴 양(마이크로달러, 토큰 단위로 올림) */
const usedMicros = async (id: string) => (await planState(id)).usedTokens * MICROS_PER_TOKEN;

test('음성 가격표: 글자 수와 녹음 길이로 세고, 돈이 들지 않는 엔진은 0', () => {
  assert.equal(ttsMicros('openrouter', 800), 136_000, '구글 목소리 800자 $0.136');
  assert.equal(ttsMicros('openai', 800), 40_000);
  assert.equal(ttsMicros('elevenlabs', 800), 240_000);
  assert.equal(sttMicros('elevenlabs', 720), 80_000, 'Scribe 12분 $0.08');
  assert.equal(sttMicros('openai', 720), 72_000);
  for (const free of ['browser', 'local']) {
    assert.equal(ttsMicros(free, 800), 0);
    assert.equal(sttMicros(free, 720), 0);
  }
  // 녹음 크기로 어림한 길이: webm은 초당 16KB, 서버 안 모델에 보내는 WAV는 초당 32KB
  assert.equal(recordedSeconds(160_000, 'audio/webm'), 10);
  assert.equal(recordedSeconds(320_000, 'audio/wav'), 10);
});

test('모의면접 몇 번에는 지금 서버가 쓰는 음성 값이 들어간다', () => {
  // 음성 키가 없으면 기기 음성이라 글 AI 값만
  assert.equal(interviewVoiceMicros(), 0);
  assert.equal(interviewMicros(), 85_800);
  assert.equal(products().plans[0].weeklyInterviews, 11.6);

  // 커리어센터 AI 키(OpenRouter)만 있으면 구글 목소리로 읽어 준다. 받아쓰기는 기기나 서버 안 모델이라 0
  process.env.OPENROUTER_API_KEY = 'x';
  if (voiceStatus().stt !== 'local') assert.equal(voiceStatus().stt, 'browser');
  assert.equal(interviewMicros(), 85_800 + 136_000);
  assert.deepEqual(products().plans.map((p) => p.weeklyInterviews), [4.5, 14.4, 45]);

  // ElevenLabs 받아쓰기까지 쓰면 12분 $0.08가 더해진다
  process.env.ELEVENLABS_API_KEY = 'y';
  process.env.TTS_ENGINE = 'openrouter';
  assert.equal(interviewMicros(), 85_800 + 136_000 + 80_000);
  assert.deepEqual(products().plans.map((p) => p.weeklyInterviews), [3.3, 10.6, 33.1]);
});

test('돈이 드는 읽어주기는 이용권의 주간 사용량에 더하고, 캐시에서 꺼내면 세지 않는다', async () => {
  process.env.OPENROUTER_API_KEY = 'x';
  const { pass, id } = await newPass();
  const text = '먼저 자기소개 부탁드려요.';
  assert.equal((await tts(text, pass)).status, 200);
  assert.equal(outside.length, 1);
  const after1 = await usedMicros(id);
  assert.ok(after1 >= ttsMicros('openrouter', text.length) && after1 < ttsMicros('openrouter', text.length) + MICROS_PER_TOKEN, `구글 목소리 값만큼 (${after1})`);

  assert.equal((await tts(text, pass)).status, 200);
  assert.equal(outside.length, 1, '같은 문장은 캐시에서 꺼낸다');
  assert.equal(await usedMicros(id), after1, '캐시는 0');
  // 채팅과 같은 개인정보 설정을 붙인다
  assert.equal(orBodies.at(-1)?.provider?.data_collection, 'deny');
  assert.ok(orBodies.at(-1)?.provider?.ignore?.includes('deepseek'));
});

test('OpenRouter가 실제 청구액을 주면 그 값으로 센다', async () => {
  process.env.OPENROUTER_API_KEY = 'x';
  process.env.OPENROUTER_TTS_MODEL = 'openai/gpt-audio-mini';
  const { pass, id } = await newPass();
  assert.equal((await tts('지원 동기를 말씀해 주세요.', pass)).status, 200);
  assert.equal(await usedMicros(id), 4200, 'usage.cost $0.0042');
  assert.equal(orBodies.at(-1)?.provider?.data_collection, 'deny');
});

test('받아쓰기는 녹음 길이로 센다. 받아쓰기 쪽이 알려 준 길이와 녹음 크기로 어림한 길이 중 큰 쪽', async () => {
  process.env.ELEVENLABS_API_KEY = 'y';
  const { pass, id } = await newPass();
  sttWords = [
    { text: '네', type: 'word', start: 0.4, end: 0.9 },
    { text: '저는', type: 'word', start: 1, end: 60 },
  ];
  const r = await stt(Buffer.alloc(2000), pass);
  assert.equal(r.status, 200);
  assert.equal(r.body.text, '네 저는');
  const one = await usedMicros(id);
  assert.ok(one >= sttMicros('elevenlabs', 60) && one < sttMicros('elevenlabs', 60) + MICROS_PER_TOKEN, `1분 값 (${one})`);

  // 단어 시간이 없으면 녹음 크기로: 16KB × 30 = 30초
  sttWords = [];
  assert.equal((await stt(Buffer.alloc(16_000 * 30), pass)).status, 200);
  const two = (await usedMicros(id)) - one;
  assert.ok(Math.abs(two - sttMicros('elevenlabs', 30)) <= MICROS_PER_TOKEN, `30초 값 (${two})`);
});

test('돈이 들지 않는 길(기기 음성, 기기 받아쓰기)은 이용권 없이도 그대로 안내하고 세지 않는다', async () => {
  const { pass, id } = await newPass();
  const r = await tts('기기 목소리로 읽어요.', pass);
  assert.equal(r.status, 400, '음성 키가 없으면 기기 음성으로 돌아가라고 알린다');
  if (voiceStatus().stt === 'browser') assert.equal((await stt(Buffer.alloc(2000), pass)).status, 400);
  assert.equal(outside.length, 0);
  assert.equal(await usedMicros(id), 0);
});

test('음성도 AI와 같은 한도를 지킨다: 이용권이 없으면 403, 넘겨 주는 양까지 다 쓰면 402', async () => {
  process.env.OPENROUTER_API_KEY = 'x';
  const none = await tts('이용권 없이 읽어 주세요.');
  assert.equal(none.status, 403);
  assert.equal(none.body?.code, 'need-plan');
  assert.equal(outside.length, 0, '막힌 요청은 바깥에 보내지 않는다');

  // 구독하지 않은 무료 사용자도 기기 음성으로 쓴다. 바깥 음성 회사에 보내지 않는다
  const free = await newPass(false);
  const freeTts = await tts('무료로 읽어 주세요.', free.pass);
  assert.equal(freeTts.status, 403);
  assert.equal(freeTts.body?.code, 'need-plan');
  assert.equal(outside.length, 0, '무료 사용자의 음성은 바깥에 보내지 않는다');
  assert.equal(await usedMicros(free.id), 0);
  // 받아쓰기는 무료 사용자도 바깥 엔진으로 받고, 그 사람의 무료 몫에서 센다
  process.env.ELEVENLABS_API_KEY = 'y';
  const freeStt = await stt(Buffer.alloc(2000), free.pass);
  assert.equal(freeStt.status, 200);
  assert.ok((await usedMicros(free.id)) > 0, '무료 사용자의 받아쓰기도 무료 몫에서 센다');
  delete process.env.ELEVENLABS_API_KEY;
  outside.length = 0;

  const { pass, id } = await newPass();
  // 이번 주 몫을 다 써도, 하던 면접은 넘겨 주는 양(모의면접 1.5번 값) 안에서 사람 목소리로 끝까지 마친다
  await chargeUsage(id, (await planState(id)).limitTokens * MICROS_PER_TOKEN);
  assert.equal((await planState(id)).leftTokens, 0);
  assert.equal((await tts('하던 면접의 다음 질문이에요.', pass)).status, 200);

  // 넘겨 주는 양까지 다 쓰면 막는다. 화면은 기기 음성으로 이어 간다
  process.env.ELEVENLABS_API_KEY = 'y';
  process.env.TTS_ENGINE = 'openrouter';
  await chargeUsage(id, Math.ceil(1.5 * interviewMicros()));
  const tired = await tts('새 문장이에요.', pass);
  assert.equal(tired.status, 402);
  assert.equal(tired.body?.code, 'tired');
  const sttTired = await stt(Buffer.alloc(2000), pass);
  assert.equal(sttTired.status, 402);
  // 이미 만든 소리(캐시)는 돈이 들지 않아 그대로 준다
  assert.equal((await tts('하던 면접의 다음 질문이에요.', pass)).status, 200);
});
