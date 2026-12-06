import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Http2Server } from 'node:http2';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';

const home = await mkdtemp(join(tmpdir(), 'cc-apns-'));
process.env.CC_DATA_HOME = home;
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
process.env.APNS_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
process.env.APNS_KEY_ID = 'KEY1234567';
process.env.APNS_TEAM_ID = 'TEAM123456';

/** 받은 요청과 돌려줄 답 (차례대로) */
const seen: { path: string; headers: Record<string, string>; body: string }[] = [];
let replies: { status: number; reason?: string }[] = [];
const server: Http2Server = createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (d: string) => (body += d));
  req.on('end', () => {
    seen.push({ path: req.url, headers: req.headers as Record<string, string>, body });
    const r = replies.shift() ?? { status: 200 };
    res.writeHead(r.status, { 'content-type': 'application/json' });
    res.end(r.reason ? JSON.stringify({ reason: r.reason }) : '');
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
process.env.APNS_HOST_OVERRIDE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const { apnsResult, resetApns, sendApns } = await import('../src/apns.ts');
const { resetPushState, sendTest, subscribeApns } = await import('../src/push.ts');
after(() => {
  resetApns();
  server.close();
});

const TOKEN = 'ab'.repeat(32);

test('APNs 답을 보냄, 지움, 다른 서버, 실패로 나눈다', () => {
  assert.equal(apnsResult(200, ''), 'sent');
  assert.equal(apnsResult(410, '{"reason":"Unregistered"}'), 'gone');
  assert.equal(apnsResult(400, '{"reason":"BadDeviceToken"}'), 'wrong-env');
  assert.equal(apnsResult(500, 'oops'), 'error');
});

test('서명한 토큰과 알림 내용을 APNs 형식으로 보낸다', async () => {
  seen.length = 0;
  replies = [{ status: 200 }];
  const r = await sendApns(TOKEN, 'production', { title: '새 공고', body: '토스, 서버 개발', url: '/#/inbox', collapseId: 'new-jobs', ttl: 600 }, Date.parse('2026-12-06T00:00:00Z'));
  assert.equal(r, 'sent');
  const req = seen[0];
  assert.equal(req.path, `/3/device/${TOKEN}`);
  assert.equal(req.headers['apns-topic'], 'app.careercenter.mobile');
  assert.equal(req.headers['apns-push-type'], 'alert');
  assert.equal(req.headers['apns-collapse-id'], 'new-jobs');
  assert.deepEqual(JSON.parse(req.body), { aps: { alert: { title: '새 공고', body: '토스, 서버 개발' }, sound: 'default' }, url: '/#/inbox' });
  // 인증 토큰은 ES256으로 서명되어 공개 키로 확인된다
  const [h, p, s] = req.headers.authorization.replace(/^bearer /, '').split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'ES256', kid: 'KEY1234567' });
  assert.equal(JSON.parse(Buffer.from(p, 'base64url').toString()).iss, 'TEAM123456');
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
});

test('토큰이 개발용 서버 것이면 반대쪽으로 다시 보내고 기억한다', async () => {
  resetPushState();
  await subscribeApns('device-ios-1', TOKEN);
  seen.length = 0;
  replies = [{ status: 400, reason: 'BadDeviceToken' }, { status: 200 }];
  assert.equal(await sendTest('device-ios-1'), true);
  assert.equal(seen.length, 2);
  const saved = JSON.parse(await readFile(join(home, 'push', 'store.json'), 'utf8'));
  assert.deepEqual(saved.devices['device-ios-1'].apns, { token: TOKEN, env: 'sandbox' });
});

test('앱을 지운 기기(Unregistered)는 저장소에서 지운다', async () => {
  resetPushState();
  await subscribeApns('device-ios-2', TOKEN);
  replies = [{ status: 410, reason: 'Unregistered' }];
  assert.equal(await sendTest('device-ios-2'), false);
  const saved = JSON.parse(await readFile(join(home, 'push', 'store.json'), 'utf8'));
  assert.equal(saved.devices['device-ios-2'], undefined);
});
