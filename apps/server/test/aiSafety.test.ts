import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import express from 'express';
import sharp from 'sharp';
import { z } from 'zod';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-ai-safety-'));
for (const k of ['ANTHROPIC_API_KEY', 'CC_PUBLIC', 'CC_ALLOWED_HOSTS']) process.env[k] = '';
process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
process.env.CC_FREE_POOL_WEEKLY_USD = '20';

const { AnthropicApiProvider } = await import('../src/providers/anthropic-api.ts');
const { runCli } = await import('../src/providers/subscription-cli.ts');
const { providers, route, sliceTall, MAX_IMAGE_SIDE } = await import('../src/routes/shared.ts');
const plan = await import('../src/plan.ts');
const { addUsage, begin, chargeUsage, issuePass, metered, planState, reserveMicros, setCostModel, usageMicros, verifyPass, MAX_IN_FLIGHT, MICROS_PER_TOKEN } = plan;
import type { AIProvider } from '../src/providers/types.ts';

setCostModel('claude-opus-5-5');
const Schema = z.object({ answer: z.string(), score: z.number() });
const usage = { input_tokens: 2000, output_tokens: 800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

/** beta.messages.create와 stream만 흉내 낸다 */
function fakeClient(opts: { text?: string; streamFails?: boolean }) {
  const sent: { params: any; options: any }[] = [];
  const client = {
    beta: {
      messages: {
        create: async (params: any, options: any) => {
          sent.push({ params, options });
          return { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: opts.text ?? '{}' }] };
        },
        stream: (params: any, options: any) => {
          sent.push({ params, options });
          return {
            currentMessage: { model: 'claude-opus-5-5', usage: { input_tokens: 3000, output_tokens: 100 } },
            finalMessage: async () => {
              throw new Error('연결이 끊겼어요');
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, sent };
}

test('Claude API: 답이 스키마에 맞지 않아도 쓴 토큰은 센다', async () => {
  const { client, sent } = fakeClient({ text: '{"answer":"좋아요"}' });
  let micros = 0;
  await assert.rejects(
    metered(() => new AnthropicApiProvider(client).run({ kind: 'evaluate', system: '평가', prompt: '답', schema: Schema }), async (m) => void (micros = m)),
    /읽지 못했어요/,
  );
  assert.equal(micros, usageMicros('claude-opus-5-5', usage));
  // 시스템 프롬프트는 캐시하고, 기다리는 시간과 다시 보내는 횟수를 정해 보낸다
  assert.deepEqual(sent[0].params.system, [{ type: 'text', text: '평가', cache_control: { type: 'ephemeral' } }]);
  assert.equal(sent[0].params.output_config.format.type, 'json_schema');
  assert.equal(typeof sent[0].params.output_config.format.parse, 'undefined');
  assert.ok(sent[0].options.timeout > 0 && sent[0].options.timeout <= 300_000);
  assert.equal(sent[0].options.maxRetries, 2);
  assert.ok(sent[0].options.signal instanceof AbortSignal);
});

test('Claude API: 맞는 답은 검사해 돌려주고, 조사가 중간에 끊겨도 받은 만큼 센다', async () => {
  const ok = fakeClient({ text: '{"answer":"좋아요","score":80}' });
  assert.deepEqual(await new AnthropicApiProvider(ok.client).run({ kind: 'evaluate', system: '평가', prompt: '답', schema: Schema }), { answer: '좋아요', score: 80 });

  const { client } = fakeClient({ streamFails: true });
  let micros = 0;
  await assert.rejects(metered(() => new AnthropicApiProvider(client).run({ kind: 'research', system: '조사', prompt: '회사', schema: Schema, web: true }), async (m) => void (micros = m)));
  assert.equal(micros, usageMicros('claude-opus-5-5', { input_tokens: 3000, output_tokens: 100 }));
});

test('Claude API: 화면이 끊으면 그만둔 요청(499)으로 바꾼다', async () => {
  const ac = new AbortController();
  const client = {
    beta: {
      messages: {
        create: (_p: unknown, options: { signal: AbortSignal }) =>
          new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))),
      },
    },
  } as unknown as Anthropic;
  const run = new AnthropicApiProvider(client).run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema, signal: ac.signal });
  ac.abort();
  await assert.rejects(run, (e: { status?: number }) => e.status === 499);
});

// ───────── 동시에 보내는 요청 ─────────

test('한 이용권은 동시에 정한 수까지만 돌리고, 끝나면 다시 받는다', async () => {
  const id = (await verifyPass(await issuePass()))!;
  const tickets = [];
  for (let i = 0; i < MAX_IN_FLIGHT; i++) tickets.push(await begin(id, false));
  assert.ok(tickets.every((t) => t.verdict === 'ok'));
  assert.equal((await begin(id, false)).verdict, 'busy');
  const first = tickets[0];
  if (first.verdict !== 'ok') throw new Error('unreachable');
  await first.settle(1000);
  // 두 번 불러도 한 번만 센다
  await first.settle(1000);
  assert.equal((await begin(id, false)).verdict, 'ok');
  assert.equal((await planState(id)).usedTokens, Math.ceil(1000 / MICROS_PER_TOKEN));
});

test('남은 몫은 끝나지 않은 요청이 잡아 둔 값을 빼고 본다', async () => {
  const id = (await verifyPass(await issuePass()))!;
  // 무료 첫 주 0.8달러에서 조금만 남긴다
  const left = Math.floor(reserveMicros() / 2);
  await chargeUsage(id, 800_000 - left);
  const a = await begin(id, false);
  assert.equal(a.verdict, 'ok');
  // 첫 요청이 잡아 둔 값이 남은 몫보다 커서 새로 시작하는 요청은 받지 않는다 (예전에는 동시에 몇 개든 받았다)
  assert.equal((await begin(id, false)).verdict, 'tired');
  if (a.verdict !== 'ok') throw new Error('unreachable');
  await a.settle(10);
  assert.equal((await begin(id, false)).verdict, 'ok');
});

// ───────── 화면이 끊으면 멈추기 ─────────

async function serve(handler: (provider: AIProvider) => Promise<unknown>) {
  const errors: unknown[] = [];
  const app = express();
  app.use(express.json());
  app.post('/api/test', route(z.object({ provider: z.enum(['claude-subscription', 'anthropic-api']) }), (_b, provider) => handler(provider)));
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    errors.push(err);
    res.status(500).json({});
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return { server, errors, port: (server.address() as AddressInfo).port };
}

/** 요청을 보내고 ms 뒤에 연결을 끊는다 */
function sendAndHangUp(port: number, body: unknown, ms: number, pass?: string) {
  const req = request({ host: '127.0.0.1', port, path: '/api/test', method: 'POST', headers: { 'content-type': 'application/json', ...(pass ? { 'x-cc-pass': pass } : {}) } });
  req.on('error', () => undefined);
  req.end(JSON.stringify(body));
  setTimeout(() => req.destroy(), ms);
}

const until = async (ok: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 20));
};

test('화면이 연결을 끊으면 AI 요청에 멈춤 신호가 가고, 오류가 새지 않는다', async () => {
  let seen: AbortSignal | undefined;
  const real = providers['claude-subscription'];
  providers['claude-subscription'] = {
    id: 'claude-subscription',
    status: real.status.bind(real),
    run: (task) =>
      new Promise((_, reject) => {
        seen = task.signal;
        task.signal?.addEventListener('abort', () => reject(new Error('멈춤')));
      }),
  };
  const { server, errors, port } = await serve((p) => p.run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }));
  try {
    sendAndHangUp(port, { provider: 'claude-subscription' }, 100);
    await until(() => !!seen?.aborted);
    assert.equal(seen?.aborted, true);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(errors.length, 0);
  } finally {
    providers['claude-subscription'] = real;
    server.close();
  }
});

test('끊긴 커리어센터 AI 요청은 그때까지 쓴 만큼만 세고 잡아 둔 자리를 푼다', async () => {
  const pass = await issuePass();
  const id = (await verifyPass(pass))!;
  const real = providers['anthropic-api'];
  providers['anthropic-api'] = {
    id: 'anthropic-api',
    status: real.status.bind(real),
    run: (task) =>
      new Promise((_, reject) => {
        addUsage('claude-opus-5-5', { input_tokens: 1000, output_tokens: 0 });
        task.signal?.addEventListener('abort', () => reject(new Error('멈춤')));
      }),
  };
  const { server, errors, port } = await serve((p) => p.run({ kind: 'evaluate', system: 's', prompt: 'p', schema: Schema }));
  try {
    sendAndHangUp(port, { provider: 'anthropic-api' }, 150, pass);
    const want = Math.ceil(usageMicros('claude-opus-5-5', { input_tokens: 1000 }) / MICROS_PER_TOKEN);
    await until(async () => (await planState(id)).usedTokens === want);
    assert.equal((await planState(id)).usedTokens, want);
    assert.equal(errors.length, 0);
    // 자리를 풀었으니 다시 정한 수만큼 받는다
    const again = [];
    for (let i = 0; i < MAX_IN_FLIGHT; i++) again.push((await begin(id, false)).verdict);
    assert.deepEqual(again, Array(MAX_IN_FLIGHT).fill('ok'));
  } finally {
    providers['anthropic-api'] = real;
    server.close();
  }
});

// ───────── 구독 CLI ─────────

test('구독 CLI: 출력이 상한을 넘으면 멈춘다', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cc-cli-'));
  await assert.rejects(runCli(process.execPath, ['-e', 'process.stdout.write("x".repeat(50000))'], { cwd, maxBytes: 1000 }), /너무 길어요/);
  const ok = await runCli(process.execPath, ['-e', 'process.stdout.write("hello")'], { cwd, maxBytes: 1000 });
  assert.equal(ok.stdout, 'hello');
});

test('구독 CLI: 시간이 지나 SIGTERM을 무시하면 SIGKILL로 끝낸다', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'cc-cli-'));
  // SIGTERM을 무시하게 해 둔 뒤에 pid를 적는다 (node가 늦게 뜨는 때를 생각해 시간을 넉넉히 둔다)
  const script = 'process.on("SIGTERM", () => {}); require("fs").writeFileSync("pid", String(process.pid)); setInterval(() => {}, 1000);';
  // 테스트를 한꺼번에 돌려 컴퓨터가 바쁘면 node가 pid를 적기 전에 시간이 끝날 수 있다. 그때는 시간을 늘려 한 번 더 한다
  let pid = 0;
  for (const timeoutMs of [2500, 10000]) {
    await assert.rejects(runCli(process.execPath, ['-e', script], { cwd, timeoutMs, killGraceMs: 300 }), (e: { status?: number }) => e.status === 504);
    pid = Number(await readFile(join(cwd, 'pid'), 'utf8').catch(() => '0'));
    if (pid) break;
  }
  assert.ok(pid > 0, 'pid를 적기 전에 끝났어요');
  const alive = () => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await until(() => !alive());
  assert.equal(alive(), false);
});

// ───────── 그림 ─────────

test('그림: EXIF 방향대로 돌린 뒤 길이를 재고 자른다', async () => {
  // 가로 3000 x 세로 1000으로 저장했지만 방향 6(90도 돌림)이라 실제로는 세로로 긴 그림
  const data = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#ffffff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const out = await sliceTall({ data, mediaType: 'image/jpeg' });
  assert.ok(out.length >= 2);
  for (const o of out) assert.equal((await sharp(o.data).metadata()).width, 1000);
});

test('그림: 너무 큰 그림은 줄이고, 작은 그림은 그대로 둔다', async () => {
  const huge = await sharp({ create: { width: 5000, height: 3000, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const [one, ...rest] = await sliceTall({ data: huge, mediaType: 'image/png' });
  assert.equal(rest.length, 0);
  const meta = await sharp(one.data).metadata();
  assert.equal(meta.width, MAX_IMAGE_SIDE);
  assert.equal(meta.height, 1200);

  const tall = await sharp({ create: { width: 4000, height: 9000, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
  const slices = await sliceTall({ data: tall, mediaType: 'image/jpeg' });
  assert.ok(slices.length >= 2 && slices.length <= 10);
  for (const s of slices) assert.equal((await sharp(s.data).metadata()).width, MAX_IMAGE_SIDE);

  const small = { data: await sharp({ create: { width: 800, height: 600, channels: 3, background: '#ffffff' } }).png().toBuffer(), mediaType: 'image/png' };
  assert.deepEqual(await sliceTall(small), [small]);
});
