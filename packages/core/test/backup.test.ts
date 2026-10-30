import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP_VERSION, makeBackup, parseBackup } from '../src/index.ts';

const data = {
  profile: { name: '민', experiences: [{ id: 'e1' }] },
  sessions: [{ id: 's1', answers: [], questions: [] }],
  settings: { provider: 'demo' },
  goals: [{ id: 'g1', company: '토스' }],
  avatar: null,
  weakness: {},
};

test('새 형식: 버전과 시각을 담고 그대로 읽는다', () => {
  const file = makeBackup(data, new Date('2026-10-18T00:00:00Z'));
  assert.equal(file.version, BACKUP_VERSION);
  const p = parseBackup(JSON.stringify(file));
  assert.equal(p.exportedAt, '2026-10-18T00:00:00.000Z');
  assert.deepEqual(p.entries.map(([k]) => k).sort(), ['goals', 'profile', 'sessions', 'settings', 'weakness'], '빈 값(avatar: null)은 뺀다');
});

test('옛 형식(버전 없이 항목만)도 읽는다', () => {
  const p = parseBackup(JSON.stringify(data));
  assert.equal(p.exportedAt, null);
  assert.equal(p.entries.length, 5);
});

test('망가진 항목이 하나라도 있으면 전체를 거절하고 항목 이름을 알려 준다', () => {
  assert.throws(() => parseBackup(JSON.stringify({ ...data, goals: [{ company: 'id 없음' }] })), /목표/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, profile: 'x' })), /내 정보/);
});

test('JSON이 아니거나 빈 파일, 더 새 버전은 거절한다', () => {
  assert.throws(() => parseBackup('not json'), /읽지 못했어요/);
  assert.throws(() => parseBackup(JSON.stringify({ unknown: 1 })), /가져올 기록이 없어요/);
  assert.throws(() => parseBackup(JSON.stringify({ version: 99, data })), /새 버전/);
  assert.throws(() => parseBackup(JSON.stringify({ version: 2, data: [] })), /형식이 아니에요/);
});
