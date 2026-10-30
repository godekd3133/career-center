import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.READER_GAP_MS = '0';
const { politeGet, readCapped, ReadError } = await import('../src/fetcher.ts');

type Route = { status: number; headers?: Record<string, string>; body?: BodyInit | null };
function mockFetch(routes: Record<string, Route>) {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = input.toString();
    seen.push(url);
    assert.equal(init?.redirect, 'manual');
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    const r = routes[url];
    if (!r) throw new Error(`no route ${url}`);
    return new Response(r.body ?? null, { status: r.status, headers: r.headers });
  }) as typeof fetch;
  return seen;
}
const status = (e: unknown) => e instanceof ReadError && e.status;

test('리다이렉트 도착지도 허용한 채용 사이트인지 다시 본다', async () => {
  let seen = mockFetch({ 'https://www.saramin.co.kr/a': { status: 302, headers: { location: 'https://169.254.169.254/latest/meta-data' } } });
  await assert.rejects(politeGet('https://www.saramin.co.kr/a'), (e) => status(e) === 422);
  assert.ok(!seen.some((u) => u.includes('169.254')));

  seen = mockFetch({ 'https://www.saramin.co.kr/b': { status: 301, headers: { location: 'http://www.saramin.co.kr/b' } } });
  await assert.rejects(politeGet('https://www.saramin.co.kr/b'), (e) => status(e) === 422);

  mockFetch({
    'https://www.saramin.co.kr/c': { status: 301, headers: { location: '/c2' } },
    'https://www.saramin.co.kr/c2': { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: '<p>공고</p>' },
  });
  assert.equal(await politeGet('https://www.saramin.co.kr/c'), '<p>공고</p>');

  await assert.rejects(politeGet('https://evil.example/x'), (e) => status(e) === 422);
});

test('content-length 없이 오는 큰 응답도 읽는 도중에 끊는다', async () => {
  let pulled = 0;
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(64 * 1024));
    },
  });
  mockFetch({ 'https://www.saramin.co.kr/big': { status: 200, body: endless } });
  await assert.rejects(politeGet('https://www.saramin.co.kr/big'), (e) => status(e) === 502);
  // 5MB 언저리에서 멈춘다
  assert.ok(pulled < 200, String(pulled));

  const small = await readCapped(new Response('hello'), 10);
  assert.equal(new TextDecoder().decode(small), 'hello');
  await assert.rejects(readCapped(new Response('x'.repeat(20)), 10), (e) => status(e) === 502);
});
