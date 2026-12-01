import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serialByKey, writeFileAtomic } from '../src/atomicFile.ts';

test('임시 파일에 쓴 뒤 이름을 바꾸고, 임시 파일은 남지 않는다', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cc-atomic-'));
  const file = join(dir, 'a', 'b.json');
  await Promise.all(Array.from({ length: 20 }, (_, i) => writeFileAtomic(file, JSON.stringify({ i, pad: 'x'.repeat(10_000) }), { mode: 0o600 })));
  const got = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(typeof got.i, 'number');
  assert.deepEqual(await readdir(join(dir, 'a')), ['b.json']);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test('같은 열쇠의 일은 차례로, 앞의 일이 실패해도 다음 일은 돈다', async () => {
  const run = serialByKey();
  const log: string[] = [];
  const job = (name: string, ms: number, fail = false) => async () => {
    log.push(`${name}<`);
    await new Promise((r) => setTimeout(r, ms));
    log.push(`>${name}`);
    if (fail) throw new Error(name);
    return name;
  };
  const a = run('k', job('a', 20, true));
  const b = run('k', job('b', 1));
  const c = run('other', job('c', 1));
  await assert.rejects(a);
  assert.equal(await b, 'b');
  await c;
  // a가 끝난 뒤에야 b가 시작한다. 다른 열쇠(c)는 기다리지 않는다
  assert.ok(log.indexOf('>a') < log.indexOf('b<'));
  assert.ok(log.indexOf('c<') < log.indexOf('>a'));
});
