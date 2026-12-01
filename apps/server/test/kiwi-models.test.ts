import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 기기 안 형태소 분석이 받아 가는 Kiwi 모델 파일 (GET /api/models/kiwi/:file). 가짜 파일로 확인한다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-kiwi-test-'));
const dir = await mkdtemp(join(tmpdir(), 'cc-kiwi-models-'));
for (const k of ['CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT', 'CC_MODELS_DIR']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
process.env.CC_DEVICE_MODELS_DIR = dir;
const { app } = await import('../src/index.ts');
const { KIWI_DEVICE_FILES } = await import('../src/local-speech.ts');

let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test('모델 파일이 다 없으면 받기를 알리지 않는다', async () => {
  const status = (await (await fetch(`${base}/api/voice/status`)).json()) as { morph: boolean; morphDownload: number };
  assert.equal(status.morphDownload, 0);
  assert.equal((await fetch(`${base}/api/models/kiwi/cong.mdl`)).status, 404);
});

test('모델 파일이 있으면 크기를 알리고 정해 둔 파일만 내준다', async () => {
  for (const f of KIWI_DEVICE_FILES) await writeFile(join(dir, f), Buffer.alloc(10, 1));
  await writeFile(join(dir, 'multi.dict'), 'x');
  const status = (await (await fetch(`${base}/api/voice/status`)).json()) as { morph: boolean; morphDownload: number };
  assert.equal(status.morphDownload, KIWI_DEVICE_FILES.length * 10);
  // 서버 안 분석은 켜지지 않는다 (CC_DEVICE_MODELS_DIR은 내주기만)
  assert.equal(status.morph, false);
  const res = await fetch(`${base}/api/models/kiwi/sj.morph`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.equal((await res.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(`${base}/api/models/kiwi/multi.dict`)).status, 404);
  assert.equal((await fetch(`${base}/api/models/kiwi/..%2Fsecret`)).status, 404);
});
