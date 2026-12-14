import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다. 4411이 아니라 빈 포트로 띄운다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-server-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'READER_ORIGIN', 'YIO_API_ORIGIN', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { testPurchaseOpen } = await import('../src/plan.ts');
const { resetRateLimits } = await import('../src/security.ts');
const { ClaudeSubscriptionProvider, ChatGPTSubscriptionProvider } = await import('../src/providers/subscription-cli.ts');

let server: Server;
let port = 0;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  port = (server.address() as AddressInfo).port;
});
after(() => server.close());
beforeEach(() => {
  process.env.CC_API_HOST = '127.0.0.1';
  process.env.CC_ALLOWED_HOSTS = '';
  process.env.CC_RATE_LIMIT = '';
  resetRateLimits();
});

/** 공개 서버처럼 동작하게 한다 (실제로는 루프백에서 듣지만 설정은 0.0.0.0) */
const goPublic = () => {
  process.env.CC_API_HOST = '0.0.0.0';
  process.env.CC_ALLOWED_HOSTS = 'cc.example.com';
};

interface Res {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: any;
}
function call(method: string, path: string, opts: { host?: string; json?: unknown; raw?: Buffer; type?: string; headers?: Record<string, string> } = {}): Promise<Res> {
  const payload = opts.raw ?? (opts.json !== undefined ? Buffer.from(JSON.stringify(opts.json)) : undefined);
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          host: opts.host ?? `127.0.0.1:${port}`,
          ...(payload ? { 'content-type': opts.type ?? 'application/json', 'content-length': String(payload.length) } : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body: unknown = text;
          try {
            body = JSON.parse(text);
          } catch {
            /* 글자 그대로 */
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const insight = { companySummary: '회사', talentTraits: [{ trait: '주도성', description: '', evidence: '', verified: false }], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' };
const target = { company: '테스트', role: '개발자' };
const question = { id: 'q1', text: '자기소개 해 주세요', category: 'intro', intent: '첫인상', traitsProbed: ['주도성'], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
const metrics = { durationSec: 60, timeLimitSec: 90, timeStatus: 'ok', overBySec: 0, charCount: 100, syllablesPerMin: 300, paceStatus: 'ok', fillers: [{ word: '음', count: 2 }], fillerTotal: 2, fillerPerMin: 2, repetitions: [], longPauses: 0, shortPauses: 1, longestPauseSec: 1, startLatencySec: 1, hedgeCount: 0, deliveryScore: 80, notes: [] };

test('Host 머리말: 루프백 이름만 받고 다른 이름은 막는다 (DNS 리바인딩)', async () => {
  assert.equal((await call('GET', '/api/health')).status, 200);
  assert.equal((await call('GET', '/api/health', { host: `localhost:${port}` })).status, 200);
  assert.equal((await call('GET', '/api/health', { host: `[::1]:${port}` })).status, 200);
  assert.equal((await call('GET', '/api/health', { host: 'evil.example' })).status, 403);
  assert.equal((await call('GET', '/api/health', { host: `127.0.0.1.evil.example:${port}` })).status, 403);
  process.env.CC_ALLOWED_HOSTS = 'cc.example.com';
  assert.equal((await call('GET', '/api/health', { host: 'cc.example.com' })).status, 200);
});

test('AI를 고르기 전에는 AI 기능을 쓸 수 없다', async () => {
  const r = await call('POST', '/api/reverse-questions', { json: { provider: 'demo', company: 'A', role: 'B', insight } });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /AI 구독을 먼저 골라/);
  assert.equal(r.headers['x-cc-trial'], undefined);
  const list = (await call('GET', '/api/providers')).body as { id: string }[];
  assert.ok(!list.some((p) => p.id === 'demo'), '목록에 체험이 없다');
  // 속도 제한은 루프백에서 기본으로 꺼져 있다
  for (let i = 0; i < 25; i++) assert.equal((await call('POST', '/api/push/unsubscribe', { json: {} })).status, 400);
});

test('공개 모드: 서버 키 AI와 구독 AI 모두 받지 않는다', async () => {
  goPublic();
  for (const provider of ['anthropic-api', 'claude-subscription', 'chatgpt-subscription']) {
    const r = await call('POST', '/api/reverse-questions', { host: 'cc.example.com', json: { provider, company: 'A', role: 'B', insight } });
    assert.equal(r.status, 403, provider);
  }
});

test('공개 모드: 환경 변수로도 운영자 구독 공유와 시험 결제를 열 수 없다', async () => {
  goPublic();
  process.env.CC_PUBLIC_CHATGPT = '1';
  process.env.CC_TEST_PURCHASE = '1';
  try {
    const r = await call('POST', '/api/reverse-questions', { host: 'cc.example.com', json: { provider: 'chatgpt-subscription', company: 'A', role: 'B', insight } });
    assert.equal(r.status, 403);
    assert.equal((await new ChatGPTSubscriptionProvider().status()).available, false);
    await assert.rejects(new ChatGPTSubscriptionProvider().run({} as never), /구독 AI를 쓸 수 없어요/);
    assert.equal(testPurchaseOpen(true), false);
  } finally {
    process.env.CC_PUBLIC_CHATGPT = '';
    process.env.CC_TEST_PURCHASE = '';
  }
});

test('공개 모드: 구독 CLI 제공자는 꺼지고 목록에서도 고를 수 없다', async () => {
  goPublic();
  for (const p of [new ClaudeSubscriptionProvider(), new ChatGPTSubscriptionProvider()]) {
    assert.equal((await p.status()).available, false);
    await assert.rejects(p.run({ kind: 'research', system: '', prompt: '', schema: {} as never }), (e: { status?: number }) => e.status === 403);
  }
  const list = (await call('GET', '/api/providers', { host: 'cc.example.com' })).body as { id: string; available: boolean }[];
  for (const p of list) assert.equal(p.available, false, p.id);
});

test('공개 모드: 경로별 속도 제한이 걸린다', async () => {
  goPublic();
  const host = 'cc.example.com';
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) statuses.push((await call('POST', '/api/voice/stt', { host, raw: Buffer.alloc(2000), type: 'audio/webm' })).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(400), '키가 없어 400이지만 제한 안쪽');
  assert.equal(statuses[10], 429);
  const r = await call('POST', '/api/voice/stt', { host, raw: Buffer.alloc(2000), type: 'audio/webm' });
  assert.ok(Number(r.headers['retry-after']) > 0);
  let push = 0;
  for (let i = 0; i < 11; i++) push = (await call('POST', '/api/push/unsubscribe', { host, json: {} })).status;
  assert.equal(push, 429);
  let syncWrite = 0;
  for (let i = 0; i < 11; i++) syncWrite = (await call('PUT', `/api/sync/${'a'.repeat(64)}`, { host, json: {} })).status;
  assert.equal(syncWrite, 429);
});

test('깨진 JSON은 400으로 답하고 보낸 글을 로그에 남기지 않는다', async () => {
  const logged: unknown[][] = [];
  const orig = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    const secret = '비밀 자기소개서 내용 abc123';
    const r = await call('POST', '/api/evaluate', { raw: Buffer.from(`{"transcript": "${secret}`) });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /읽지 못했어요/);
    assert.ok(!JSON.stringify(r.body).includes(secret));
    assert.ok(!logged.some((a) => JSON.stringify(a).includes(secret) || a.some((x) => String(x).includes(secret))));
  } finally {
    console.error = orig;
  }
});

test('로그에 남길 오류 요약에는 본문과 JSON 조각이 들지 않는다', async () => {
  const { errorSummary } = await import('../src/providers/types.ts');
  const e = Object.assign(new Error('bad'), { body: '사용자 글', status: 500, type: 'x.y' });
  const got = errorSummary(e);
  assert.deepEqual(got, { type: 'x.y', name: 'Error', message: 'bad', status: 500, code: undefined });
  let parseErr: unknown;
  try {
    JSON.parse('{"a": "사용자 답 조각');
  } catch (err) {
    parseErr = err;
  }
  assert.equal(errorSummary(parseErr).message, undefined);
  assert.equal(errorSummary(null).name, undefined);
});

test('받아쓰기는 25MB를 넘으면 받지 않는다', async () => {
  const r = await call('POST', '/api/voice/stt', { raw: Buffer.alloc(25 * 1024 * 1024 + 10), type: 'audio/webm' });
  assert.equal(r.status, 413);
});

test('평가와 요약은 질문, 지표, 답변의 구조와 길이를 확인한다', async () => {
  const ok = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question, transcript: '제가 직접 분석해서 결과를 개선했어요', metrics } });
  assert.equal(ok.status, 403, '구조는 맞지만 AI를 고르지 않았다');
  const long = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question: { ...question, text: '가'.repeat(1001) }, transcript: '답', metrics } });
  assert.equal(long.status, 400);
  const notObject = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question: '문자열', transcript: '답', metrics: 'x' } });
  assert.equal(notObject.status, 400);

  const answer = { questionId: 'q1', question, transcript: '답변', rawTranscript: '답변', segments: [], pauses: [], durationMs: 1000, metrics, feedback: { contentScore: 70, deliveryScore: 80, fitScore: 75, improvements: ['결론 먼저'], summary: '...' } };
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [answer] } })).status, 403);
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [{ ...answer, transcript: '가'.repeat(20001) }] } })).status, 400);
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [{ nothing: true }] } })).status, 400);
});
test('응답마다 보안 머리말을 붙이고, 공개 서버만 https로 고정한다', async () => {
  const local = await call('GET', '/api/health');
  assert.equal(local.headers['x-content-type-options'], 'nosniff');
  assert.equal(local.headers['x-frame-options'], 'SAMEORIGIN');
  assert.match(String(local.headers['content-security-policy']), /frame-ancestors 'self'/);
  assert.equal(local.headers['x-powered-by'], undefined, '어떤 서버인지 밝히지 않는다');
  assert.equal(local.headers['strict-transport-security'], undefined, '로컬(http)에서는 붙이지 않는다');
  // 막힌 요청에도 붙는다
  assert.equal((await call('GET', '/api/health', { host: 'evil.example' })).headers['x-content-type-options'], 'nosniff');
  goPublic();
  assert.ok((await call('GET', '/api/health', { host: 'cc.example.com' })).headers['strict-transport-security']);
});

test('알림: 기기 id와 알림이 여는 주소는 정해진 모양만 받는다', async () => {
  // "__proto__"를 기기 id로 보내 모든 객체에 값을 심지 못한다
  for (const deviceId of ['__proto__', '__defineGetter__', 'a b c d e f g', 'short'])
    assert.equal((await call('POST', '/api/push/interest', { json: { deviceId, interest: null } })).status, 400, deviceId);
  assert.equal(({} as { interest?: unknown }).interest, undefined);
  // 등록하지 않은 기기는 물려받은 속성 이름으로 와도 없는 기기다
  const inherited = await call('POST', '/api/push/interest', { json: { deviceId: 'constructor', interest: null } });
  assert.equal(inherited.status, 200);
  assert.equal(inherited.body.ok, false);
  // 알림을 누르면 여는 주소는 앱 안의 경로만
  const reminder = { id: 'r1', at: new Date(Date.now() + 3600_000).toISOString(), title: '면접', body: '내일이에요' };
  for (const url of ['https://evil.example/', '//evil.example/', 'javascript:alert(1)'])
    assert.equal((await call('POST', '/api/push/reminders', { json: { deviceId: 'device-0001', reminders: [{ ...reminder, url }] } })).status, 400, url);
  assert.equal((await call('POST', '/api/push/reminders', { json: { deviceId: 'device-0001', reminders: [{ ...reminder, url: '/#/today' }] } })).status, 200);
});

test('공개 모드: 큰 본문을 받는 경로는 본문을 읽기 전에 속도 제한을 확인한다', async () => {
  goPublic();
  const host = 'cc.example.com';
  // 경로별 한도가 없는 POST로 와도 40번을 넘으면 본문을 읽지 않고 막는다
  let last = 0;
  for (let i = 0; i < 41; i++) last = (await call('POST', `/api/sync/${'b'.repeat(64)}`, { host, json: {} })).status;
  assert.equal(last, 429);
  // 본문이 없는 읽기는 이 한도에 들어가지 않는다
  assert.equal((await call('GET', `/api/sync/${'b'.repeat(64)}`, { host })).status, 404);
});
