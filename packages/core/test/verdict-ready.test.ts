import test from 'node:test';
import assert from 'node:assert/strict';
import { mainAnswered, verdictReady } from '../src/index.ts';

const q = (id: string) => ({ id }) as never;
const a = (questionId: string, transcript = '답') => ({ questionId, transcript }) as never;
const session = (qs: string[], as: string[]) => ({ questions: qs.map(q), answers: as.map((id) => a(id)) });

test('mainAnswered: 꼬리질문은 세지 않는다', () => {
  assert.deepEqual(mainAnswered(session(['q1', 'q1-f1', 'q2', 'q3'], ['q1', 'q1-f1'])), { answered: 1, total: 3 });
});

test('verdictReady: 한두 개 답하고 그만두면 판정하지 않는다', () => {
  const qs = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'];
  assert.equal(verdictReady(session(qs, ['q1'])), false);
  assert.equal(verdictReady(session(qs, ['q1', 'q2', 'q3'])), false);
  assert.equal(verdictReady(session(qs, ['q1', 'q2', 'q3', 'q4'])), true);
});

test('verdictReady: 질문이 셋이면 셋 다, 빈 답은 답한 것으로 치지 않는다', () => {
  assert.equal(verdictReady(session(['q1', 'q2', 'q3'], ['q1', 'q2'])), false);
  assert.equal(verdictReady(session(['q1', 'q2', 'q3'], ['q1', 'q2', 'q3'])), true);
  assert.equal(verdictReady({ questions: [q('q1')], answers: [a('q1', '  ')] }), false);
});
