import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { CORS_HEADERS } from '../src/security.ts';
import { LOCAL_STT_BUSY, withLocalSlot } from '../src/voice.ts';

async function* walk(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx)$/.test(e.name)) yield p;
  }
}

test('화면이 보내는 x-cc 머리는 모두 앱(다른 주소)에서도 허용한다', async () => {
  const used = new Set<string>();
  for await (const file of walk(join(import.meta.dirname, '../../web/src'))) {
    for (const m of (await readFile(file, 'utf8')).matchAll(/['"](x-cc-[a-z-]+)['"]/g)) used.add(m[1]);
  }
  assert.ok(used.size > 0);
  const allowed = CORS_HEADERS.split(',').map((s) => s.trim());
  for (const h of used) assert.ok(allowed.includes(h), `${h}가 CORS 허용 머리에 없어요`);
});

test('서버 안 받아쓰기는 한 번에 하나만 돌리고, 줄이 차면 503', async () => {
  process.env.CC_LOCAL_STT_CONCURRENCY = '1';
  process.env.CC_LOCAL_STT_QUEUE = '1';
  let running = 0;
  let peak = 0;
  const releases: (() => void)[] = [];
  const job = () =>
    withLocalSlot(async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise<void>((r) => releases.push(r));
      running--;
      return 'ok';
    });
  const a = job();
  const b = job();
  await assert.rejects(job(), (e: { message?: string; status?: number }) => e.message === LOCAL_STT_BUSY && e.status === 503);
  await new Promise((r) => setImmediate(r));
  assert.equal(releases.length, 1);
  releases[0]();
  assert.equal(await a, 'ok');
  await new Promise((r) => setImmediate(r));
  releases[1]();
  assert.equal(await b, 'ok');
  assert.equal(peak, 1);
  // 자리가 다 비면 바로 돈다
  const c = job();
  await new Promise((r) => setImmediate(r));
  releases[2]();
  assert.equal(await c, 'ok');
});

test('기다리다 화면이 끊으면 줄에서 빠진다', async () => {
  process.env.CC_LOCAL_STT_CONCURRENCY = '1';
  process.env.CC_LOCAL_STT_QUEUE = '2';
  let release = () => {};
  const a = withLocalSlot(() => new Promise<string>((r) => (release = () => r('a'))));
  const stop = new AbortController();
  const b = withLocalSlot(async () => 'b', stop.signal);
  stop.abort();
  await assert.rejects(b);
  release();
  assert.equal(await a, 'a');
  assert.equal(await withLocalSlot(async () => 'c'), 'c');
});
