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

test('루프백에서는 고른 제공자와 체험이 예전처럼 동작한다', async () => {
  const r = await call('POST', '/api/reverse-questions', { json: { provider: 'demo', company: 'A', role: 'B', insight } });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.items));
  assert.equal(JSON.parse(String(r.headers['x-cc-trial'])).engine, 'sample');
  assert.ok(r.headers['x-cc-trial-token'], '처음 온 기기에는 서명한 토큰을 준다');
  // 속도 제한은 루프백에서 기본으로 꺼져 있다
  for (let i = 0; i < 25; i++) assert.equal((await call('POST', '/api/push/unsubscribe', { json: {} })).status, 400);
});

test('공개 모드: 요청 본문의 provider와 상관없이 서버가 정하고 체험 횟수를 거친다', async () => {
  goPublic();
  for (const provider of ['anthropic-api', 'claude-subscription', 'chatgpt-subscription']) {
    const r = await call('POST', '/api/reverse-questions', { host: 'cc.example.com', json: { provider, company: 'A', role: 'B', insight } });
    assert.equal(r.status, 200, provider);
    assert.ok(r.headers['x-cc-trial'], `${provider}도 체험으로 처리`);
  }
});

test('공개 모드: 구독 CLI 제공자는 꺼지고 목록에서도 고를 수 없다', async () => {
  goPublic();
  for (const p of [new ClaudeSubscriptionProvider(), new ChatGPTSubscriptionProvider()]) {
    assert.equal((await p.status()).available, false);
    await assert.rejects(p.run({ kind: 'research', system: '', prompt: '', schema: {} as never }), (e: { status?: number }) => e.status === 403);
  }
  const list = (await call('GET', '/api/providers', { host: 'cc.example.com' })).body as { id: string; available: boolean }[];
  for (const p of list.filter((p) => p.id !== 'demo')) assert.equal(p.available, false, p.id);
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

test('받아쓰기는 5MB를 넘으면 받지 않는다', async () => {
  const r = await call('POST', '/api/voice/stt', { raw: Buffer.alloc(5 * 1024 * 1024 + 10), type: 'audio/webm' });
  assert.equal(r.status, 413);
});

test('평가와 요약은 질문, 지표, 답변의 구조와 길이를 확인한다', async () => {
  const ok = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question, transcript: '제가 직접 분석해서 결과를 개선했어요', metrics } });
  assert.equal(ok.status, 200);
  assert.equal(typeof ok.body.contentScore, 'number');
  const long = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question: { ...question, text: '가'.repeat(1001) }, transcript: '답', metrics } });
  assert.equal(long.status, 400);
  const notObject = await call('POST', '/api/evaluate', { json: { provider: 'demo', target, insight, question: '문자열', transcript: '답', metrics: 'x' } });
  assert.equal(notObject.status, 400);

  const answer = { questionId: 'q1', question, transcript: '답변', rawTranscript: '답변', segments: [], pauses: [], durationMs: 1000, metrics, feedback: { contentScore: 70, deliveryScore: 80, fitScore: 75, improvements: ['결론 먼저'], summary: '...' } };
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [answer] } })).status, 200);
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [{ ...answer, transcript: '가'.repeat(20001) }] } })).status, 400);
  assert.equal((await call('POST', '/api/summary', { json: { provider: 'demo', target, insight, answers: [{ nothing: true }] } })).status, 400);
});
