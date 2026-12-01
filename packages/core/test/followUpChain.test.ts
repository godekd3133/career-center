import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAskFollowUp, followUpDepth, maxFollowUps, nextProbeChoices, overlapsUpcoming, probeToReplace, questionKeywords } from '../src/index.ts';

test('꼬리질문 깊이: q1은 0, q1-f는 1, q1-f-f는 2', () => {
  assert.equal(followUpDepth('q1'), 0);
  assert.equal(followUpDepth('q1-f'), 1);
  assert.equal(followUpDepth('q1-f-f'), 2);
  assert.equal(followUpDepth('drill-fast'), 0);
});

test('영어 연습은 원 질문 하나에 꼬리질문 둘, 한국어 경험 질문도 최대 둘(더 내려갈지는 답의 질로)', () => {
  const en = { english: true };
  assert.equal(maxFollowUps(en), 2);
  assert.ok(canAskFollowUp('q1', en));
  assert.ok(canAskFollowUp('q1-f', en));
  assert.ok(!canAskFollowUp('q1-f-f', en));
  assert.equal(maxFollowUps({}), 2);
  assert.ok(canAskFollowUp('q1', {}));
  assert.ok(canAskFollowUp('q1-f', {}));
  assert.ok(!canAskFollowUp('q1-f-f', {}));
});

test('운전 모드는 영어여도 하나, 전날 30분 연습은 없음', () => {
  assert.equal(maxFollowUps({ english: true, driving: true }), 1);
  assert.ok(!canAskFollowUp('q1-f', { english: true, driving: true }));
  assert.equal(maxFollowUps({ english: true, rehearsal: true }), 0);
  assert.ok(!canAskFollowUp('q1', { rehearsal: true }));
});

test('두 번째 꼬리질문은 앞과 다른 종류', () => {
  assert.deepEqual(nextProbeChoices('didIt'), ['learned', 'redo']);
  assert.deepEqual(nextProbeChoices('result'), ['learned', 'redo']);
  assert.ok(!nextProbeChoices('learned').includes('learned'));
  assert.ok(!nextProbeChoices('redo').includes('redo'));
  assert.equal(probeToReplace('result', 'result'), 'learned');
  assert.equal(probeToReplace('didIt', 'myPart'), 'learned');
  assert.equal(probeToReplace('didIt', 'redo'), null);
  assert.equal(probeToReplace('learned', null), 'redo');
  assert.equal(probeToReplace(undefined, 'didIt'), null);
});

test('영어 핵심 낱말: 소문자, 흔한 말 빼고 어근만', () => {
  const w = questionKeywords('You mentioned you managed key accounts. What did you learn from that?');
  assert.deepEqual([...w].sort(), ['accou', 'key', 'learn', 'manag'].sort());
  assert.ok(questionKeywords('Managing KEY Account').has('manag'));
});

test('영어 꼬리질문이 남은 질문과 겹치면 겹친다고 본다', () => {
  assert.ok(overlapsUpcoming('You said you grew convenience store sales. How?', ['How did you grow sales in the convenience store channel?']));
  // 질문 꼴 낱말(what, did, you, learn에서 learn만)만 같으면 겹치지 않는다
  assert.ok(!overlapsUpcoming('You mentioned you led the team. What did you learn from that?', ['Why do you want to join our company?']));
  assert.ok(!overlapsUpcoming('What did you learn from that?', ['What did you learn from your biggest failure?']));
});

test('한국어 겹침은 예전처럼', () => {
  assert.ok(overlapsUpcoming('매출을 어떻게 올리셨나요? 올린 방법을 말씀해주세요', ['매출 올린 방법이 무엇인가요?']));
  assert.ok(!overlapsUpcoming('그때 맡은 역할은요?', ['지원 동기가 무엇인가요?']));
});
