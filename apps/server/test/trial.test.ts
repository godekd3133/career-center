import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-trial-test-'));
process.env.TRIAL_FOLLOWUP_LIMIT = '3';
delete process.env.CC_TRIAL_SECRET;
delete process.env.TRIAL_LIMIT;
const trial = await import('../src/trial.ts');

const newDevice = async () => (await trial.verifyToken(await trial.issueToken()))!;

test('기기 토큰: 서버가 서명한 것만 통과하고, 고친 토큰은 거절한다', async () => {
  const token = await trial.issueToken();
  const device = await trial.verifyToken(token);
  assert.ok(device?.startsWith('t:'));
  const [id, mac] = token.split('.');
  assert.equal(await trial.verifyToken(`${id}x.${mac}`), null);
  assert.equal(await trial.verifyToken(`${id}.${mac.slice(0, -2)}AA`), null);
  assert.equal(await trial.verifyToken('아무거나'), null);
  assert.equal(await trial.verifyToken(undefined), null);
  // 비밀값은 데이터 폴더에 한 번 만들어 둔다
  const secret = await readFile(join(process.env.CC_DATA_HOME!, 'trial', 'secret'), 'utf8');
  assert.match(secret, /^[0-9a-f]{64}$/);
});

test('큰 일은 한도까지만 AI로 처리하고, 동시에 와도 횟수를 잃지 않는다', async () => {
  const device = await newDevice();
  const results = await Promise.all(Array.from({ length: 12 }, () => trial.useTrial({ device, ip: '10.0.0.1', counted: true })));
  assert.equal(results.filter((r) => r.ai).length, trial.TRIAL_LIMIT);
  assert.equal((await trial.trialState(device)).left, 0);
  const saved = JSON.parse(await readFile(join(process.env.CC_DATA_HOME!, 'trial', 'usage.json'), 'utf8'));
  assert.equal(saved.devices[device].used, trial.TRIAL_LIMIT);
});

test('토큰을 계속 새로 받아도 IP마다 한 달 상한이 있다', async () => {
  process.env.TRIAL_IP_LIMIT = '4';
  let ai = 0;
  for (let i = 0; i < 6; i++) if ((await trial.useTrial({ device: await newDevice(), ip: '10.0.0.2', counted: true })).ai) ai++;
  assert.equal(ai, 4);
  delete process.env.TRIAL_IP_LIMIT;
});

test('딸린 호출은 같은 기기의 체험 세션에 묶이고 세션마다 상한이 있다', async () => {
  const device = await newDevice();
  const other = await newDevice();
  const start = await trial.useTrial({ device, ip: '10.0.0.3', counted: true });
  assert.ok(start.ai && start.session);
  // 세션 없이 오면 예시로
  assert.equal((await trial.useTrial({ device, ip: '10.0.0.3', counted: false })).ai, false);
  // 다른 기기가 세션 id를 가져다 써도 안 된다
  assert.equal((await trial.useTrial({ device: other, ip: '10.0.0.3', counted: false, session: start.session })).ai, false);
  const follow: boolean[] = [];
  for (let i = 0; i < 5; i++) follow.push((await trial.useTrial({ device, ip: '10.0.0.3', counted: false, session: start.session })).ai);
  assert.deepEqual(follow, [true, true, true, false, false]);
});

test('루프백에서는 세션 없는 딸린 호출을 예전처럼 처리한다', async () => {
  const device = await newDevice();
  assert.equal((await trial.useTrial({ device, ip: '127.0.0.1', counted: false, legacyFollowUps: true })).ai, false, '한 번도 안 썼으면 예시');
  await trial.useTrial({ device, ip: '127.0.0.1', counted: true });
  assert.equal((await trial.useTrial({ device, ip: '127.0.0.1', counted: false, legacyFollowUps: true })).ai, true);
});

test('예전 기기 id로 쓴 횟수는 새 토큰으로 넘어간다', async () => {
  const legacy = 'legacy-device-1234';
  await trial.useTrial({ device: legacy, ip: '127.0.0.1', counted: true });
  await trial.useTrial({ device: legacy, ip: '127.0.0.1', counted: true });
  const device = await newDevice();
  await trial.inheritUsage(legacy, device);
  assert.equal((await trial.trialState(device)).used, 2);
});

test('저장하는 기기 수에 상한이 있다', async () => {
  process.env.TRIAL_MAX_DEVICES = '1';
  assert.equal((await trial.useTrial({ device: await newDevice(), ip: '10.0.0.9', counted: true })).ai, false);
  delete process.env.TRIAL_MAX_DEVICES;
});
