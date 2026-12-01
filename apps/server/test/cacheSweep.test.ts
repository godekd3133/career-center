import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = await mkdtemp(join(tmpdir(), 'cc-sweep-'));
process.env.CC_DATA_HOME = home;
const { lazySweeper, sweepDir } = await import('../src/cacheSweep.ts');
const { sweepCompanyCache } = await import('../src/company/sources.ts');
const { sweepLogoCache } = await import('../src/logos.ts');

const DAY = 86400_000;
async function put(dir: string, name: string, bytes: number, ageMs: number, now: number) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), 'x'.repeat(bytes));
  const t = new Date(now - ageMs);
  await utimes(join(dir, name), t, t);
}

test('오래된 파일과 남은 임시 파일을 지우고, 크면 오래된 것부터 지운다', async () => {
  const dir = join(home, 'plain');
  const now = Date.now();
  await put(dir, 'old', 10, 40 * DAY, now);
  await put(dir, 'a', 100, 3 * DAY, now);
  await put(dir, 'b', 100, 2 * DAY, now);
  await put(dir, 'c', 100, 1 * DAY, now);
  await put(dir, 'x.123.tmp', 10, 2 * 3600_000, now);
  await put(dir, 'y.123.tmp', 10, 60_000, now);
  const r = await sweepDir(dir, { maxAgeMs: 30 * DAY, maxBytes: 250 }, now);
  assert.deepEqual((await readdir(dir)).sort(), ['b', 'c', 'y.123.tmp']);
  assert.equal(r.bytes, 200);
  // 폴더가 없어도 괜찮다
  assert.deepEqual(await sweepDir(join(home, 'none'), { maxAgeMs: 1, maxBytes: 1 }), { removed: 0, bytes: 0 });
});

test('회사 정보는 30일이 지나면 지운다', async () => {
  const dir = join(home, 'company');
  const now = Date.now();
  await put(dir, 'aaa.json', 10, 31 * DAY, now);
  await put(dir, 'bbb.json', 10, 5 * DAY, now);
  await sweepCompanyCache(now);
  assert.deepEqual(await readdir(dir), ['bbb.json']);
});

test('로고는 그림과 설명 파일을 함께 지우고, 회사 목록은 남긴다', async () => {
  const dir = join(home, 'logos-test');
  const now = Date.now();
  await put(dir, 'homepages.json', 10, 90 * DAY, now);
  await put(dir, '0123456789abcdef', 50, 40 * DAY, now);
  await put(dir, '0123456789abcdef.json', 5, 40 * DAY, now);
  await put(dir, 'fedcba9876543210', 50, 2 * DAY, now);
  await put(dir, 'fedcba9876543210.json', 5, 2 * DAY, now);
  await sweepLogoCache(now, dir);
  assert.deepEqual((await readdir(dir)).sort(), ['fedcba9876543210', 'fedcba9876543210.json', 'homepages.json']);
});

test('치우기는 바로 돌아오고, 한 시간에 한 번까지만 돈다', async () => {
  let runs = 0;
  const sweep = lazySweeper(async () => {
    runs++;
  });
  sweep();
  sweep();
  assert.equal(runs, 0); // 요청을 기다리게 하지 않는다
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  sweep();
  assert.equal(runs, 1);
});
