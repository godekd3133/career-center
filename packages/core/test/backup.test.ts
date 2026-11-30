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

test('항목 검사: 꼭 있어야 하는 칸만 보고, 모르는 칸이 더 있어도 그대로 가져온다', () => {
  const extra = { ...data, goals: [{ id: 'g1', company: '토스', oldField: 1 }], quests: [{ id: 'q1', title: '' }] };
  const p = parseBackup(JSON.stringify(extra));
  assert.deepEqual(p.entries.find(([k]) => k === 'goals')?.[1], extra.goals, '값은 손대지 않는다');
  assert.ok(p.entries.some(([k]) => k === 'quests'));
});

test('항목 검사: 칸 하나만 틀려도 그 항목 이름을 알려 준다', () => {
  assert.throws(() => parseBackup(JSON.stringify({ ...data, sessions: [{ id: 's1', answers: [] }] })), /면접 기록/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, settings: { provider: 1 } })), /설정/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, weakness: [] })), /약점 지도/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, avatar: { look: 3 } })), /햄스터 꾸미기/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, profile: { name: '민', experiences: [{}] } })), /내 정보/);
  assert.throws(() => parseBackup(JSON.stringify({ ...data, inbox: [1], savedJobs: 'x' })), /알림함, 저장한 공고/);
});

test('새 형식의 겉모양: 버전이 숫자가 아니면 거절, exportedAt이 글이 아니면 비운다', () => {
  assert.throws(() => parseBackup(JSON.stringify({ version: '2', data })), /형식이 아니에요/);
  assert.equal(parseBackup(JSON.stringify({ version: 1, exportedAt: 5, data })).exportedAt, null);
});

test('곤란한 질문, 공백기 답, 게임 최고 점수도 기록 항목으로 읽는다', () => {
  const p = parseBackup(JSON.stringify(makeBackup({ ...data, tough: { g1: { key: 'k', questions: [], at: 'T' } }, gapAnswer: { gap: { mine: '' } }, gamesBest: { memory: 9 } })));
  assert.ok(['tough', 'gapAnswer', 'gamesBest'].every((k) => p.entries.some(([name]) => name === k)));
  assert.throws(() => parseBackup(JSON.stringify({ ...data, gamesBest: { memory: 'x' } })), /게임 최고 점수/);
});
