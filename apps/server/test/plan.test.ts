import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-plan-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT', 'CC_TEST_PURCHASE', 'CC_WEEKLY_LIMIT_USD', 'CC_FREE_WEEKLY_USD']) process.env[k] = '';
// 첫 테스트는 무료 몫이 없는 서버로 본다 (무료 몫은 아래 테스트에서 따로 켠다)
for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
process.env.CC_API_HOST = '127.0.0.1';
const { app } = await import('../src/index.ts');
const { chargeUsage, planState, usageMicros, verifyPass, weekOf } = await import('../src/plan.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, pass?: string, json?: unknown) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(pass ? { 'x-cc-pass': pass } : {}) }, body: json === undefined ? undefined : JSON.stringify(json) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

const insight = { companySummary: '회사', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' };

test('한 주는 한국 시간 월요일 0시에 바뀐다', () => {
  // 2026-10-18(일) 23:59 KST, 2026-10-19(월) 00:00 KST
  const sun = Date.UTC(2026, 9, 18, 14, 59);
  const mon = Date.UTC(2026, 9, 18, 15, 0);
  assert.equal(weekOf(sun).week, '2026-10-12');
  assert.equal(weekOf(mon).week, '2026-10-19');
  assert.equal(new Date(weekOf(sun).resetAt).toISOString(), '2026-10-18T15:00:00.000Z');
});

test('쓴 토큰을 모델 값으로 센다', () => {
  // Opus 5.5: 입력 100만 $4 + 출력 10만 $2 + 검색 2번 $0.02
  assert.equal(usageMicros('claude-opus-5-5', { input_tokens: 1_000_000, output_tokens: 100_000, server_tool_use: { web_search_requests: 2 } }), 6_020_000);
  assert.equal(usageMicros('claude-haiku-5-5', { input_tokens: 1_000_000 }), 100_000);
});

test('구독하지 않으면 커리어센터 AI를 쓸 수 없고, 구독하면 주간 한도 안에서 쓴다', async () => {
  const noPass = await call('POST', '/api/reverse-questions', undefined, { provider: 'anthropic-api', company: 'A', role: 'B', insight });
  assert.equal(noPass.status, 403);
  assert.equal(noPass.body.code, 'need-plan');
  assert.equal((await call('POST', '/api/reverse-questions', 'forged.token', { provider: 'anthropic-api', company: 'A', role: 'B', insight })).body.code, 'need-plan');

  const { pass } = (await call('POST', '/api/plan/pass')).body;
  const id = (await verifyPass(pass))!;
  assert.ok(id);
  let plan = (await call('GET', '/api/plan', pass)).body;
  assert.equal(plan.plan, 'free');
  assert.equal(plan.limitTokens, 0);
  assert.equal((await call('POST', '/api/reverse-questions', pass, { provider: 'anthropic-api', company: 'A', role: 'B', insight })).body.code, 'need-plan');

  // 로컬에서는 테스트 결제가 열려 있다. 영수증 모양이 틀리면 받지 않는다
  const receipt = () => `test-${crypto.randomUUID()}`;
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: 'free-please' })).status, 400);
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'appstore', receipt: receipt() })).status, 400);
  plan = (await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt() })).body;
  assert.equal(plan.plan, 'lite');
  assert.equal(plan.limitTokens, 250_000);
  const liteUntil = plan.subUntil;

  // 프로로 바꾸면 한도가 바로 커진다 (프로는 $10 = 250만 토큰)
  const proReceipt = receipt();
  plan = (await call('POST', '/api/plan/buy', pass, { product: 'pro', store: 'test', receipt: proReceipt })).body;
  assert.equal(plan.plan, 'pro');
  assert.equal(plan.limitTokens, 2_500_000);
  // 같은 영수증을 다시 보내도 한 번만 준다
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'pro', store: 'test', receipt: proReceipt })).body.subUntil, plan.subUntil);
  // 같은 플랜을 다시 사면 한 달 늘어난다
  const extended = (await call('POST', '/api/plan/buy', pass, { product: 'pro', store: 'test', receipt: receipt() })).body;
  assert.ok(new Date(extended.subUntil).getTime() - new Date(plan.subUntil).getTime() >= 29 * 86_400_000);
  assert.ok(liteUntil);

  // 한도를 다 쓰면 햄스터가 지친다
  await chargeUsage(id, 10_000_000);
  plan = (await call('GET', '/api/plan', pass)).body;
  assert.equal(plan.leftTokens, 0);
  assert.deepEqual(plan.products.plans.map((p: { price: number }) => p.price), [2900, 9900, 29900]);
  const tired = await call('POST', '/api/reverse-questions', pass, { provider: 'anthropic-api', company: 'A', role: 'B', insight });
  assert.equal(tired.status, 402);
  assert.equal(tired.body.code, 'tired');

  // 리셋권이 없으면 못 쓰고, 사서 쓰면 다시 가득 찬다
  assert.equal((await call('POST', '/api/plan/reset', pass, {})).status, 409);
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'reset', store: 'test', receipt: receipt() })).body.tickets, 1);
  plan = (await call('POST', '/api/plan/reset', pass, {})).body;
  assert.equal(plan.leftTokens, 2_500_000);
  assert.equal(plan.tickets, 0);
});

test('구독하지 않아도 첫 주는 넉넉히, 그 뒤로는 매주 조금씩 무료로 쓴다', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '20';
  try {
    const { pass } = (await call('POST', '/api/plan/pass')).body;
    const id = (await verifyPass(pass))!;
    const created = Date.now();
    let plan = await planState(id, created);
    assert.equal(plan.plan, 'free');
    assert.equal(plan.welcome, true);
    assert.equal(plan.limitTokens, 200_000);
    // 무료 몫이 있으면 구독하지 않아도 need-plan으로 막지 않는다 (키가 없어 실제 호출은 실패한다)
    assert.notEqual((await call('POST', '/api/reverse-questions', pass, { provider: 'anthropic-api', company: 'A', role: 'B', insight })).body.code, 'need-plan');

    // 다음 주부터는 매주 조금씩
    plan = await planState(id, created + 8 * 86_400_000);
    assert.equal(plan.welcome, false);
    assert.equal(plan.limitTokens, 50_000);
    assert.equal(plan.leftTokens, 50_000);
  } finally {
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('구독하지 않은 기기 전체가 쓰는 무료 몫에는 주간 상한이 있다 (이용권을 새로 받아 계속 쓰지 못하게)', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '1';
  try {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await verifyPass((await call('POST', '/api/plan/pass')).body.pass))!);
    // 두 기기가 무료로 $0.5씩 쓰면 이번 주 무료 몫 $1이 바닥난다
    await chargeUsage(ids[0], 500_000);
    assert.ok((await planState(ids[2])).leftTokens > 0);
    await chargeUsage(ids[1], 500_000);
    const third = await planState(ids[2]);
    assert.equal(third.leftTokens, 0);
    // 다음 주에는 다시 채워진다
    assert.ok((await planState(ids[2], Date.now() + 8 * 86_400_000)).leftTokens > 0);
  } finally {
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('공개 서버에서는 결제 연동 전까지 시험 구매를 받지 않는다', async () => {
  process.env.CC_API_HOST = '0.0.0.0';
  try {
    const { pass } = (await call('POST', '/api/plan/pass')).body;
    assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'plus', store: 'test', receipt: `test-${crypto.randomUUID()}` })).status, 501);
    assert.equal((await call('GET', '/api/plan', pass)).body.purchaseOpen, false);
  } finally {
    process.env.CC_API_HOST = '127.0.0.1';
  }
});
