import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TtsCache } from '../src/voice.ts';

test('읽어주기 캐시: 크기 상한을 넘으면 가장 오래 안 쓴 것부터 지운다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cc-tts-test-'));
  const cache = new TtsCache(() => dir, () => 250);
  const blob = (c: string) => Buffer.alloc(100, c);
  await cache.put('a', blob('a'));
  await cache.put('b', blob('b'));
  assert.ok(await cache.get('a'), 'a를 최근에 쓴 것으로');
  await cache.put('c', blob('c'));
  assert.equal(await cache.get('b'), null, 'b가 가장 오래 안 써서 지워진다');
  assert.ok(await cache.get('a'));
  assert.ok(await cache.get('c'));
  assert.ok(cache.bytes <= 250);
  assert.deepEqual((await readdir(dir)).sort(), ['a.mp3', 'c.mp3']);
  // 상한보다 큰 파일은 담지 않는다
  await cache.put('big', Buffer.alloc(300));
  assert.equal(await cache.get('big'), null);
});

test('읽어주기 캐시: 서버를 다시 켜도 폴더에서 목록을 읽고 상한을 지킨다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cc-tts-test-'));
  const first = new TtsCache(() => dir, () => 1000);
  for (const k of ['a', 'b', 'c']) await first.put(k, Buffer.alloc(100));
  // 마지막으로 쓴 시각: a가 가장 오래, c가 가장 최근
  await utimes(join(dir, 'a.mp3'), 1000, 1000);
  await utimes(join(dir, 'b.mp3'), 2000, 2000);
  await utimes(join(dir, 'c.mp3'), 3000, 3000);
  const second = new TtsCache(() => dir, () => 150);
  assert.ok(await second.get('c'));
  assert.deepEqual(await readdir(dir), ['c.mp3']);
});
