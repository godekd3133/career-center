import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InterviewSession } from '@cc/core';
import { finaleStats } from '../src/lib/finaleStats.ts';

const ans = (questionId: string, at: string, score?: number) => ({ questionId, transcript: '답', answeredAt: at, durationMs: 60_000, feedback: score === undefined ? undefined : { contentScore: score } }) as unknown as InterviewSession['answers'][number];

test('마무리 화면 숫자: 다시 답한 질문은 한 번, 꼬리질문은 따로, 시간은 분으로', () => {
  const session = {
    createdAt: '2026-12-02T10:00:00Z',
    questions: [{ id: 'q1' }, { id: 'q1-f1' }, { id: 'q2' }] as InterviewSession['questions'],
    answers: [ans('q1', '2026-12-02T10:02:00Z', 60), ans('q1-f1', '2026-12-02T10:05:00Z', 85), ans('q1', '2026-12-02T10:06:00Z', 90), ans('q2', '2026-12-02T10:12:00Z', 70)],
  };
  const s = finaleStats(session);
  assert.equal(s.answered, 3);
  assert.equal(s.follows, 1);
  assert.equal(s.minutes, 12);
  // 다시 답한 90점이 아니라 첫 시도끼리 견준다
  assert.equal(s.best, 2);
});

test('평가가 하나뿐이면 가장 좋은 답을 짚지 않는다', () => {
  const s = finaleStats({ createdAt: '2026-12-02T10:00:00Z', questions: [{ id: 'q1' }] as InterviewSession['questions'], answers: [ans('q1', '2026-12-02T10:00:20Z', 80)] });
  assert.equal(s.best, null);
  assert.equal(s.minutes, 1);
});
