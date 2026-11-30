import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = await mkdtemp(join(tmpdir(), 'cc-sync-'));
process.env.CC_DATA_HOME = home;
const { getVault, MAX_VAULT_CHARS, putVault, pruneVaults, resetSyncState, startVaultPruner } = await import('../src/sync.ts');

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

test('같은 보관함에 동시에 써도 파일이 섞이지 않고, 마지막에 온 것이 남는다', async () => {
  resetSyncState();
  process.env.SYNC_WRITES_PER_10MIN = '1000';
  const v = id(777);
  const bodies = Array.from({ length: 12 }, (_, i) => ({ iv: `iv${i}`, data: String(i % 10).repeat(50_000 + i * 1000), updatedAt: new Date().toISOString() }));
  await Promise.all(bodies.map((b) => putVault(v, b, 'same-ip')));
  const got = await getVault(v);
  assert.equal(got?.iv, 'iv11');
  assert.equal(got?.data, bodies[11].data);
  // 끝난 뒤 임시 파일이 남지 않는다
  const names = await readdir(join(home, 'sync'));
  assert.ok(!names.some((n) => n.endsWith('.tmp')), names.join(','));
  delete process.env.SYNC_WRITES_PER_10MIN;
});

test('기록이 너무 크면 413으로 알려 준다', async () => {
  resetSyncState();
  const big = { ...body, data: 'x'.repeat(MAX_VAULT_CHARS + 1) };
  await assert.rejects(putVault(id(40), big, 'big'), (e) => status(e) === 413 && /기록이 너무 커서/.test((e as Error).message));
  assert.equal(await getVault(id(40)), null);
});

test('받기만 해도 보관함 시각을 새로 해서 지워지지 않는다', async () => {
  resetSyncState();
  await putVault(id(50), body, 'r');
  const file = join(home, 'sync', `${id(50)}.json`);
  const old = new Date(Date.now() - 400 * 86400_000);
  await utimes(file, old, old);
  resetSyncState();
  const before = (await stat(file)).size;
  assert.ok(await getVault(id(50)));
  const st = await stat(file);
  assert.ok(Date.now() - st.mtimeMs < 60_000);
  assert.equal(st.size, before);
  await pruneVaults(true);
  assert.ok(await getVault(id(50)));
});

test('서버를 켜면 쓰기가 없어도 오래된 보관함을 지운다', async () => {
  resetSyncState();
  await putVault(id(60), body, 's');
  const old = new Date(Date.now() - 400 * 86400_000);
  await utimes(join(home, 'sync', `${id(60)}.json`), old, old);
  resetSyncState();
  startVaultPruner();
  for (let i = 0; i < 50 && (await readdir(join(home, 'sync'))).includes(`${id(60)}.json`); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(!(await readdir(join(home, 'sync'))).includes(`${id(60)}.json`));
  resetSyncState();
});
