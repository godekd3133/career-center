import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STT_TIMEOUT_MS, sttTimeoutFor } from '../src/lib/sttTimeout.ts';

test('받아쓰기 기다릴 시간: 바깥 엔진과 길이를 모르면 40초', () => {
  assert.equal(sttTimeoutFor('openai', 120), STT_TIMEOUT_MS);
  assert.equal(sttTimeoutFor('local', null), STT_TIMEOUT_MS);
});

test('받아쓰기 기다릴 시간: 서버 안 모델은 녹음 길이에 맞춰 늘리고 2.5분에서 멈춘다', () => {
  assert.equal(sttTimeoutFor('local', 10), STT_TIMEOUT_MS);
  assert.equal(sttTimeoutFor('local', 90), 78_000);
  assert.equal(sttTimeoutFor('local', 600), 150_000);
});
