import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = await mkdtemp(join(tmpdir(), 'cc-push-'));
process.env.CC_DATA_HOME = home;
const { publicKey, pushOptions, reminderKind, resetPushState, vapidKeys } = await import('../src/push.ts');
const file = join(home, 'push', 'store.json');

test('처음에 동시에 불러도 VAPID 키는 한 쌍만 만들고, 주인만 읽게 저장한다', async () => {
  resetPushState();
  const keys = await Promise.all(Array.from({ length: 10 }, () => publicKey()));
  assert.equal(new Set(keys).size, 1);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(saved.vapid.publicKey, keys[0]);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(join(home, 'push')), ['store.json']);
  // 다시 켜도(메모리를 비워도) 같은 키를 쓴다
  resetPushState();
  assert.equal(await publicKey(), keys[0]);
});

test('예전에 누구나 읽게 만든 저장 파일은 불러올 때 권한을 좁힌다', async () => {
  resetPushState();
  const prev = await vapidKeys();
  await mkdir(join(home, 'push'), { recursive: true });
  await writeFile(file, JSON.stringify({ vapid: prev, devices: {} }));
  await chmod(file, 0o644);
  resetPushState();
  assert.equal(await publicKey(), prev.publicKey);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test('알림 종류에 맞춰 유효 시간, 급한 정도, 묶음을 정한다', () => {
  const now = Date.parse('2026-11-29T09:00:00Z');
  // 면접 직전: 면접 시작 무렵(latest)까지만, 급하게
  const warm = pushOptions({ id: 'warm-goal1', at: '2026-11-29T08:30:00Z', latest: '2026-11-29T09:50:00Z' }, now);
  assert.equal(warm.TTL, 50 * 60);
  assert.equal(warm.urgency, 'high');
  // 매일 알림: 12시간, 보통, 새 매일 알림이 아직 못 전한 앞 알림을 바꾼다
  const daily = pushOptions({ id: 'daily-2026-11-29' }, now);
  assert.deepEqual(daily, { TTL: 12 * 3600, urgency: 'normal', topic: 'daily' });
  assert.equal(pushOptions({ id: 'daily-2026-11-30' }, now).topic, 'daily');
  // 목표마다 묶음이 다르다 (다른 회사 면접 알림을 덮지 않게)
  const a = pushOptions({ id: 'eve-goalA' }, now).topic!;
  const b = pushOptions({ id: 'eve-goalB' }, now).topic!;
  assert.notEqual(a, b);
  assert.ok(a.startsWith('eve-'));
  // 이미 지난 latest여도 최소 1분, topic은 32자 안의 URL-safe 글자
  assert.equal(pushOptions({ id: 'doc0-x', latest: '2026-11-29T08:00:00Z' }, now).TTL, 60);
  for (const id of ['stage-interviewResult-abcdefghijklmnop-0', 'ev-warm-e1', 'weird id with spaces', 'new-jobs', 'test']) {
    const t = pushOptions({ id }, now).topic!;
    assert.ok(t.length <= 32 && /^[A-Za-z0-9_-]+$/.test(t), `${id} → ${t}`);
  }
  assert.equal(reminderKind('ev-warm-e1'), 'ev-warm');
  assert.equal(reminderKind('stage-docResult-g1-0'), 'stage-docResult');
  assert.equal(reminderKind('mystery'), 'other');
});
