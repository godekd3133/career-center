import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = await mkdtemp(join(tmpdir(), 'cc-sync-'));
process.env.CC_DATA_HOME = home;
const { getVault, putVault, pruneVaults, resetSyncState } = await import('../src/sync.ts');

const id = (n: number) => n.toString(16).padStart(64, '0');
const body = { iv: 'iv', data: 'x'.repeat(100), updatedAt: new Date().toISOString() };
const status = (e: unknown) => (e as { status?: number }).status;

test('보관함 수에 상한이 있다', async () => {
  resetSyncState();
  process.env.SYNC_MAX_VAULTS = '3';
  process.env.SYNC_NEW_VAULTS_PER_DAY = '100';
  for (let i = 1; i <= 3; i++) await putVault(id(i), body, `ip${i}`);
  await assert.rejects(putVault(id(4), body, 'ip4'), (e) => status(e) === 503);
  // 이미 있는 보관함은 계속 쓸 수 있다
  await putVault(id(1), body, 'ip1');
  delete process.env.SYNC_MAX_VAULTS;
  delete process.env.SYNC_NEW_VAULTS_PER_DAY;
});

test('한 IP가 새로 만드는 보관함 수와 쓰기 빈도를 묶는다', async () => {
  resetSyncState();
  process.env.SYNC_NEW_VAULTS_PER_DAY = '2';
  process.env.SYNC_WRITES_PER_10MIN = '5';
  await putVault(id(10), body, 'same');
  await putVault(id(11), body, 'same');
  await assert.rejects(putVault(id(12), body, 'same'), (e) => status(e) === 429);
  // 다른 IP는 영향 없음
  await putVault(id(12), body, 'other');
  // 쓰기 빈도: same은 이미 3번 썼다
  await putVault(id(10), body, 'same');
  await putVault(id(10), body, 'same');
  await assert.rejects(putVault(id(10), body, 'same'), (e) => status(e) === 429);
  delete process.env.SYNC_NEW_VAULTS_PER_DAY;
  delete process.env.SYNC_WRITES_PER_10MIN;
});

test('전체 크기에 상한이 있다', async () => {
  resetSyncState();
  process.env.SYNC_MAX_TOTAL_MB = '0';
  await assert.rejects(putVault(id(30), body, 'q'), (e) => status(e) === 503);
  delete process.env.SYNC_MAX_TOTAL_MB;
});

test('오래 쓰지 않은 보관함은 지운다', async () => {
  resetSyncState();
  await putVault(id(20), body, 'p');
  await putVault(id(21), body, 'p');
  const old = new Date(Date.now() - 400 * 86400_000);
  await utimes(join(home, 'sync', `${id(20)}.json`), old, old);
  resetSyncState();
  assert.ok((await pruneVaults(true)) >= 1);
  assert.equal(await getVault(id(20)), null);
  assert.ok(await getVault(id(21)));
  assert.ok(!(await readdir(join(home, 'sync'))).includes(`${id(20)}.json`));
});
