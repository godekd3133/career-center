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
const { admit, chargeUsage, interviewMicros, planState, products, setCanceled, setCostModel, usageMicros, verifyPass, weekOf } = await import('../src/plan.ts');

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
  assert.deepEqual(plan.products.plans.map((p: { price: number }) => p.price), [4900, 19800, 49800]);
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

test('리셋권은 가장 싼 구독보다 싸고, 구독 중에만 산다', async () => {
  const { plans, reset } = products();
  assert.ok(reset.price < Math.min(...plans.map((p) => p.price)));
  const { pass } = (await call('POST', '/api/plan/pass')).body;
  const receipt = () => `test-${crypto.randomUUID()}`;
  const refused = await call('POST', '/api/plan/buy', pass, { product: 'reset', store: 'test', receipt: receipt() });
  assert.equal(refused.status, 409);
  assert.equal((await call('GET', '/api/plan', pass)).body.tickets, 0);
  await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt() });
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'reset', store: 'test', receipt: receipt() })).body.tickets, 1);
});

test('가상 결제는 결제 수단 종류만 받고, 결제 내역에 남고, 최근 결제부터 취소하면 이용권이 되돌아간다', async () => {
  const { pass } = (await call('POST', '/api/plan/pass')).body;
  const receipt = () => `test-${crypto.randomUUID()}`;
  // 카드 번호 같은 값은 받지 않는다
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt(), method: 'card', cardNumber: '4111111111111111' })).status, 400);
  assert.equal((await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt(), method: 'bitcoin' })).status, 400);
  assert.deepEqual((await call('GET', '/api/plan/history', pass)).body.orders, []);

  let plan = (await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt(), method: 'easy' })).body;
  assert.equal(plan.plan, 'lite');
  plan = (await call('POST', '/api/plan/buy', pass, { product: 'plus', store: 'test', receipt: receipt(), method: 'card' })).body;
  assert.equal(plan.plan, 'plus');
  plan = (await call('POST', '/api/plan/buy', pass, { product: 'reset', store: 'test', receipt: receipt(), method: 'phone' })).body;
  assert.equal(plan.tickets, 1);

  let { orders } = (await call('GET', '/api/plan/history', pass)).body;
  assert.deepEqual(orders.map((o: { product: string }) => o.product), ['reset', 'plus', 'lite']);
  assert.deepEqual(orders.map((o: { method: string }) => o.method), ['phone', 'card', 'easy']);
  assert.deepEqual(orders.map((o: { price: number }) => o.price), [990, 19800, 4900]);
  // 가장 최근 결제만 취소할 수 있다
  assert.deepEqual(orders.map((o: { refundable: boolean }) => o.refundable), [true, false, false]);
  assert.equal((await call('POST', '/api/plan/refund', pass, { orderId: orders[1].id })).status, 409);
  assert.equal((await call('POST', '/api/plan/refund', pass, { orderId: 'nothing-here' })).status, 404);

  // 리셋권을 취소하면 한 장이 빠지고, 플러스를 취소하면 라이트로 돌아가고, 라이트까지 취소하면 무료로 돌아간다
  plan = (await call('POST', '/api/plan/refund', pass, { orderId: orders[0].id })).body;
  assert.equal(plan.tickets, 0);
  assert.equal(plan.plan, 'plus');
  plan = (await call('POST', '/api/plan/refund', pass, { orderId: orders[1].id })).body;
  assert.equal(plan.plan, 'lite');
  assert.equal(plan.limitTokens, 250_000);
  // 같은 결제를 두 번 취소하지 않는다
  assert.equal((await call('POST', '/api/plan/refund', pass, { orderId: orders[1].id })).status, 409);
  plan = (await call('POST', '/api/plan/refund', pass, { orderId: orders[2].id })).body;
  assert.equal(plan.plan, 'free');
  assert.equal(plan.subUntil, null);
  ({ orders } = (await call('GET', '/api/plan/history', pass)).body);
  assert.ok(orders.every((o: { refundedAt: string | null; refundable: boolean }) => o.refundedAt && !o.refundable));
});

test('쓴 리셋권은 결제 취소하지 못한다', async () => {
  const { pass } = (await call('POST', '/api/plan/pass')).body;
  const receipt = () => `test-${crypto.randomUUID()}`;
  await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt() });
  await call('POST', '/api/plan/buy', pass, { product: 'reset', store: 'test', receipt: receipt() });
  await call('POST', '/api/plan/reset', pass, {});
  const { orders } = (await call('GET', '/api/plan/history', pass)).body;
  assert.equal(orders[0].refundable, false);
  assert.equal((await call('POST', '/api/plan/refund', pass, { orderId: orders[0].id })).status, 409);
});

test('구독은 한 번에 해지하고, 해지해도 만료일까지 쓰고, 다시 켜거나 새로 결제하면 이어진다', async () => {
  const { pass } = (await call('POST', '/api/plan/pass')).body;
  const id = (await verifyPass(pass))!;
  const receipt = () => `test-${crypto.randomUUID()}`;
  // 구독하지 않았으면 해지할 것이 없다
  assert.equal((await call('POST', '/api/plan/cancel', pass, {})).status, 409);
  assert.equal((await call('GET', '/api/plan', pass)).body.renews, false);

  let plan = (await call('POST', '/api/plan/buy', pass, { product: 'lite', store: 'test', receipt: receipt() })).body;
  assert.equal(plan.renews, true);
  const until = plan.subUntil;

  // 해지하면 다음 결제만 꺼지고 플랜과 만료일은 그대로다
  plan = (await call('POST', '/api/plan/cancel', pass, {})).body;
  assert.equal(plan.plan, 'lite');
  assert.equal(plan.renews, false);
  assert.equal(plan.subUntil, until);
  assert.equal(await admit(id, false), 'ok');

  // 만료 전이면 결제 없이 다시 켠다
  plan = (await call('POST', '/api/plan/resume', pass, {})).body;
  assert.equal(plan.renews, true);
  assert.equal(plan.subUntil, until);

  // 해지한 뒤 새로 결제해도 다시 이어진다
  await call('POST', '/api/plan/cancel', pass, {});
  plan = (await call('POST', '/api/plan/buy', pass, { product: 'plus', store: 'test', receipt: receipt() })).body;
  assert.equal(plan.plan, 'plus');
  assert.equal(plan.renews, true);

  // 만료일이 지나면 무료로 돌아가고, 다시 켜기 대신 새로 시작한다
  await call('POST', '/api/plan/cancel', pass, {});
  const later = Date.now() + 31 * 86_400_000;
  const expired = await planState(id, later);
  assert.equal(expired.plan, 'free');
  assert.equal(expired.renews, false);
  assert.equal(await setCanceled(id, false, later), 'no-plan');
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

test('남은 몫을 모의면접 횟수로 센다', () => {
  setCostModel('deepseek/deepseek-v4.1-flash');
  // 입력 12.6만 $0.3/100만 + 출력 4만 $1.2/100만 = $0.0858
  assert.equal(interviewMicros(), 85_800);
  // 라이트($1)는 모의면접 약 11번
  assert.equal(products().plans[0].weeklyInterviews, 11.6);
  // 모르는 모델은 비싼 값으로 넉넉히 센다
  setCostModel('');
  assert.ok(interviewMicros() > 1_000_000);
  setCostModel('deepseek/deepseek-v4.1-flash');
});

test('이미 시작한 모의면접과 대화는 몫이 떨어져도 끝까지 마치고, 새로 시작하지는 않는다', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '20';
  setCostModel('deepseek/deepseek-v4.1-flash');
  try {
    const { pass } = (await call('POST', '/api/plan/pass')).body;
    const id = (await verifyPass(pass))!;
    const fresh = await planState(id);
    assert.equal(fresh.leftInterviews, 9.3);
    assert.equal(fresh.limitInterviews, 9.3);
    assert.equal(await admit(id, false), 'ok');

    // 이번 주 몫을 다 쓰면 새 면접은 시작하지 않지만, 하던 면접은 이어 간다
    await chargeUsage(id, 800_000);
    const empty = await planState(id);
    assert.equal(empty.leftTokens, 0);
    assert.equal(empty.leftInterviews, 0);
    assert.equal(await admit(id, false), 'tired');
    assert.equal(await admit(id, true), 'ok');
    // 서버도 같은 판단: 첫 대화는 지쳤다고 막고, 오류 대신 다시 차는 때와 AI 없이 되는 것을 알려 준다
    const start = await call('POST', '/api/discovery', pass, { provider: 'anthropic-api', messages: [] });
    assert.equal(start.status, 402);
    assert.equal(start.body.code, 'tired');
    assert.match(start.body.error, /월요일 0시/);
    assert.doesNotMatch(start.body.error, /토큰/);

    // 넘겨 주는 양에도 끝이 있다 (모의면접 1.5번 값)
    await chargeUsage(id, Math.ceil(1.5 * interviewMicros()));
    assert.equal(await admit(id, true), 'tired');
    const going = await call('POST', '/api/discovery', pass, { provider: 'anthropic-api', messages: [{ role: 'coach', text: '안녕하세요' }, { role: 'user', text: '네' }] });
    assert.equal(going.body.code, 'tired');

    // 다음 주에는 다시 새로 시작할 수 있다
    assert.equal(await admit(id, false, Date.now() + 8 * 86_400_000), 'ok');
  } finally {
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('무료 몫 전체 상한은 이어 하는 대화도 넘지 못하고, 상한 가까이에서는 새 시작을 먼저 막는다', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '1';
  try {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await verifyPass((await call('POST', '/api/plan/pass')).body.pass))!);
    await chargeUsage(ids[2], 10_000);
    // 무료 몫 $1 중 $0.96를 쓰면 새로 시작은 못 하고, 이미 시작한 대화는 이어 간다
    await chargeUsage(ids[0], 500_000);
    await chargeUsage(ids[1], 450_000);
    assert.equal(await admit(ids[2], false), 'tired');
    assert.equal(await admit(ids[2], true), 'ok');
    // 상한에 닿으면 이어 하는 대화도 멈춘다
    await chargeUsage(ids[1], 40_000);
    assert.equal(await admit(ids[2], true), 'tired');
  } finally {
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('구독하지 않고 무료 몫도 없는 서버에서는 이어 하는 요청도 구독부터 안내한다', async () => {
  const id = (await verifyPass((await call('POST', '/api/plan/pass')).body.pass))!;
  assert.equal(await admit(id, true), 'need-plan');
});

test('같은 IP나 기기가 이용권을 계속 새로 받아도 첫 주 몫은 한 주에 3장까지만 준다', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '1000';
  const { issuePass } = await import('../src/plan.ts');
  const welcomeOf = async (token: string) => (await planState((await verifyPass(token))!)).welcome;
  try {
    // 한 IP에서 세 장까지는 첫 주 몫, 네 번째부터는 보통 무료 몫만
    const fromIp: boolean[] = [];
    for (let i = 0; i < 4; i++) fromIp.push(await welcomeOf(await issuePass({ ip: '203.0.113.7' }, true)));
    assert.deepEqual(fromIp, [true, true, true, false]);
    const extra = await planState((await verifyPass(await issuePass({ ip: '203.0.113.7' }, true)))!);
    assert.equal(extra.limitTokens, 50_000);
    // IPv6는 /64로 묶는다
    for (let i = 0; i < 3; i++) assert.equal(await welcomeOf(await issuePass({ ip: `2001:db8:1:2::${i + 1}` }, true)), true);
    assert.equal(await welcomeOf(await issuePass({ ip: '2001:db8:1:2:ffff::9' }, true)), false);
    // 같은 기기가 IP를 바꿔 받아도 센다
    for (let i = 0; i < 3; i++) assert.equal(await welcomeOf(await issuePass({ ip: `198.51.100.${i + 1}`, device: 'dev-x' }, true)), true);
    assert.equal(await welcomeOf(await issuePass({ ip: '198.51.100.99', device: 'dev-x' }, true)), false);
    // 다음 주에는 다시 받는다
    const nextWeek = Date.now() + 7 * 86_400_000;
    const later = (await verifyPass(await issuePass({ ip: '203.0.113.7' }, true, nextWeek)))!;
    assert.equal((await planState(later, nextWeek)).welcome, true);
    // 상한을 켜지 않으면(로컬) 세지 않는다
    for (let i = 0; i < 5; i++) assert.equal(await welcomeOf(await issuePass({ ip: '203.0.113.7' })), true);
  } finally {
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('지난주 IP와 기기 해시는 이용권을 새로 받지 않아도 파일에서 지운다', async () => {
  const { issuePass, pruneWelcomeGrants } = await import('../src/plan.ts');
  const { readFile } = await import('node:fs/promises');
  const file = join(process.env.CC_DATA_HOME!, 'plan', 'passes.json');
  await issuePass({ ip: '192.0.2.44', device: 'dev-prune' }, true);
  const saved = () => readFile(file, 'utf8').then((t) => JSON.parse(t) as { welcomeGrants?: { counts: Record<string, number> } });
  assert.ok(Object.keys((await saved()).welcomeGrants?.counts ?? {}).length > 0);
  // IP 원문은 남기지 않는다
  assert.ok(!(await readFile(file, 'utf8')).includes('192.0.2.44'));
  // 같은 주에는 그대로 둔다
  assert.equal(await pruneWelcomeGrants(), false);
  // 8일 뒤에는 지운다
  assert.equal(await pruneWelcomeGrants(Date.now() + 8 * 86_400_000), true);
  assert.equal((await saved()).welcomeGrants, undefined);
});

test('공개 모드의 이용권 받기도 IP마다 첫 주 몫을 센다', async () => {
  process.env.CC_FREE_FIRST_WEEK_USD = '0.8';
  process.env.CC_FREE_WEEKLY_USD = '0.2';
  process.env.CC_FREE_POOL_WEEKLY_USD = '1000';
  process.env.CC_RATE_LIMIT = 'on';
  const { resetRateLimits } = await import('../src/security.ts');
  resetRateLimits();
  try {
    const welcome: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      const { pass } = (await call('POST', '/api/plan/pass')).body;
      welcome.push((await planState((await verifyPass(pass))!)).welcome);
    }
    assert.deepEqual(welcome, [true, true, true, false]);
  } finally {
    process.env.CC_RATE_LIMIT = '';
    resetRateLimits();
    for (const k of ['CC_FREE_FIRST_WEEK_USD', 'CC_FREE_WEEKLY_USD', 'CC_FREE_POOL_WEEKLY_USD']) process.env[k] = '0';
  }
});

test('웹 앱에 없는 파일 주소는 화면 대신 404로 본다', async () => {
  const { missingFile } = await import('../src/index.ts');
  assert.equal(missingFile('/assets/index-old.js'), true);
  assert.equal(missingFile('/assets/x'), true);
  assert.equal(missingFile('/sw.js'), true);
  assert.equal(missingFile('/'), false);
  assert.equal(missingFile('/goals'), false);
});

test('공고 그림 읽기, 공고, 로고에도 속도 제한이 걸린다', async () => {
  process.env.CC_RATE_LIMIT = 'on';
  const { resetRateLimits, LIMITS } = await import('../src/security.ts');
  resetRateLimits();
  try {
    let last = 0;
    for (let i = 0; i <= LIMITS.jobs[0].max; i++) last = (await fetch(`${base}/api/jobs/search?q=${'a'.repeat(200)}`)).status;
    assert.equal(last, 429);
    for (let i = 0; i <= LIMITS.ai[0].max; i++) last = (await call('POST', '/api/posting-image', undefined, {})).status;
    assert.equal(last, 429);
    for (let i = 0; i <= LIMITS.logo[0].max; i++) last = (await fetch(`${base}/api/logo`)).status;
    assert.equal(last, 429);
  } finally {
    process.env.CC_RATE_LIMIT = '';
    resetRateLimits();
  }
});
