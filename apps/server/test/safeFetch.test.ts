import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlockedUrlError, checkUrl, guardedLookup, isPrivateIp, safeFetch, TooLargeError, type Hop, type Transport } from '../src/safeFetch.ts';

test('내부 주소를 알아본다', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::10.0.0.1', 'not-an-ip']) {
    assert.ok(isPrivateIp(ip), ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.ok(!isPrivateIp(ip), ip);
});

test('주소만 보고 막을 수 있는 것은 연결 전에 막는다', () => {
  for (const u of ['http://example.com', 'https://127.0.0.1/', 'https://[::1]/', 'https://169.254.169.254/latest/meta-data', 'https://[::ffff:127.0.0.1]/', 'https://localhost/', 'https://user:pw@example.com/', 'https://example.com:8443/', 'file:///etc/passwd', 'nonsense']) {
    assert.throws(() => checkUrl(u), BlockedUrlError, u);
  }
  assert.equal(checkUrl('https://example.com/a').hostname, 'example.com');
});

test('이름을 풀어 내부 주소가 나오면 연결하지 않는다', async () => {
  type Answer = { address: string; family: number };
  const fake = (answers: Answer[]) => ((_h: string, _o: unknown, cb: (e: null, a: Answer[]) => void) => cb(null, answers)) as never;
  const run = (answers: Answer[], all = false) =>
    new Promise<unknown>((resolve, reject) => guardedLookup(fake(answers))('x.test', { all }, (err, addr) => (err ? reject(err) : resolve(addr))));
  await assert.rejects(run([{ address: '10.0.0.5', family: 4 }]), BlockedUrlError);
  // 하나라도 섞여 있으면 막는다
  await assert.rejects(run([{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]), BlockedUrlError);
  assert.equal(await run([{ address: '93.184.216.34', family: 4 }]), '93.184.216.34');
  assert.deepEqual(await run([{ address: '93.184.216.34', family: 4 }], true), [{ address: '93.184.216.34', family: 4 }]);
});

/** 가짜 전송: 주소마다 정해 둔 응답을 돌려주고, 받은 주소를 기록한다 */
function fakeTransport(routes: Record<string, { status: number; headers?: Record<string, string>; chunks?: Uint8Array[] }>) {
  const seen: string[] = [];
  let closed = 0;
  const transport: Transport = async (url) => {
    seen.push(url.toString());
    const r = routes[url.toString()];
    if (!r) throw new Error(`no route ${url}`);
    const chunks = r.chunks ?? [];
    const hop: Hop = {
      status: r.status,
      headers: r.headers ?? {},
      body: (async function* () {
        for (const c of chunks) yield c;
      })(),
      close: () => void closed++,
    };
    return hop;
  };
  return { transport, seen, closed: () => closed };
}

test('리다이렉트는 갈 곳마다 다시 확인한다', async () => {
  const toPrivate = fakeTransport({ 'https://a.example/': { status: 302, headers: { location: 'https://169.254.169.254/latest/meta-data' } } });
  await assert.rejects(safeFetch('https://a.example/', { maxBytes: 1000, transport: toPrivate.transport }), BlockedUrlError);
  assert.deepEqual(toPrivate.seen, ['https://a.example/']);

  const toHttp = fakeTransport({ 'https://a.example/': { status: 301, headers: { location: 'http://a.example/' } } });
  await assert.rejects(safeFetch('https://a.example/', { maxBytes: 1000, transport: toHttp.transport }), BlockedUrlError);

  const ok = fakeTransport({
    'https://a.example/': { status: 301, headers: { location: '/home' } },
    'https://a.example/home': { status: 200, headers: { 'content-type': 'text/html' }, chunks: [Buffer.from('<html>')] },
  });
  const res = await safeFetch('https://a.example/', { maxBytes: 1000, transport: ok.transport });
  assert.equal(res.body.toString(), '<html>');
  assert.equal(res.finalUrl, 'https://a.example/home');

  const loop = fakeTransport({ 'https://a.example/': { status: 302, headers: { location: 'https://a.example/' } } });
  await assert.rejects(safeFetch('https://a.example/', { maxBytes: 1000, maxRedirects: 3, transport: loop.transport }), BlockedUrlError);
  assert.equal(loop.seen.length, 4);
});

test('크기 한도를 넘으면 읽는 도중에 끊는다', async () => {
  // content-length 없이 조금씩 오는 응답
  const chunk = new Uint8Array(1024);
  const many = Array.from({ length: 100 }, () => chunk);
  const t = fakeTransport({ 'https://a.example/big': { status: 200, chunks: many } });
  await assert.rejects(safeFetch('https://a.example/big', { maxBytes: 10_000, transport: t.transport }), TooLargeError);
  assert.ok(t.closed() >= 1);

  // content-length가 크면 읽기 전에 끊는다
  const declared = fakeTransport({ 'https://a.example/big': { status: 200, headers: { 'content-length': '999999' }, chunks: [chunk] } });
  await assert.rejects(safeFetch('https://a.example/big', { maxBytes: 10_000, transport: declared.transport }), TooLargeError);

  const small = fakeTransport({ 'https://a.example/s': { status: 200, chunks: [chunk, chunk] } });
  assert.equal((await safeFetch('https://a.example/s', { maxBytes: 10_000, transport: small.transport })).body.length, 2048);
});

test('받을 이름 목록을 주면 리다이렉트로 가는 곳마다 다시 확인한다', async () => {
  const allowHost = (h: string) => /(^|\.)saramin\.co\.kr$/.test(h);
  const { transport, seen } = fakeTransport({
    'https://img.saramin.co.kr/a.png': { status: 302, headers: { location: 'https://evil.example.com/a.png' } },
    'https://img.saramin.co.kr/b.png': { status: 200, headers: { 'content-type': 'image/png' }, chunks: [new Uint8Array([1, 2])] },
  });
  await assert.rejects(safeFetch('https://img.saramin.co.kr/a.png', { maxBytes: 100, allowHost, transport }), BlockedUrlError);
  assert.deepEqual(seen, ['https://img.saramin.co.kr/a.png']);
  await assert.rejects(safeFetch('https://evil.example.com/a.png', { maxBytes: 100, allowHost, transport }), BlockedUrlError);
  assert.equal((await safeFetch('https://img.saramin.co.kr/b.png', { maxBytes: 100, allowHost, transport })).body.length, 2);
});
