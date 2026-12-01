import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNumbers, numberValues, retryTargets, targetHit } from '../src/index.ts';

const FIRST = '저는 팀 프로젝트에서 일정 관리를 맡았습니다. 열심히 해서 마감을 지켰습니다.';
const IMPROVED = '저는 다섯 명 팀 프로젝트에서 일정 관리를 맡았습니다. 매일 아침 10분 점검을 만들어 마감을 이틀 앞당겼습니다. 그 뒤로 팀에서 이 방식을 계속 썼습니다.';

test('다듬은 답에서 첫 답에 없던 숫자와 낱말이 든 문장을 한두 개 고른다', () => {
  const t = retryTargets(FIRST, IMPROVED);
  assert.ok(t.length >= 1 && t.length <= 2);
  assert.match(t[0].text, /10분 점검/);
  assert.ok(t[0].numbers.includes('10'));
  // 첫 답에 있던 말("일정 관리를 맡았습니다")만 있는 문장은 고르지 않는다
  assert.ok(!t.some((x) => x.text.startsWith('저는 다섯 명') && x.numbers.length === 0 && x.words.length < 2));
});

test('다시 한 답이 숫자를 다른 표기로 말해도 넣었다고 본다', () => {
  const [goal] = retryTargets(FIRST, IMPROVED);
  assert.equal(targetHit(goal, '매일 아침 10분씩 점검하는 시간을 만들어서 마감을 이틀 앞당겼어요'), true);
  // 받아쓰기가 "삼천사백"으로 적어도 서류의 "3,400"과 같은 숫자로 본다
  const [big] = retryTargets('저는 회원 관리를 했습니다.', '저는 회원 3,400명의 탈퇴 이유를 모아 안내를 고쳤습니다.');
  assert.deepEqual(big.numbers, ['3400']);
  assert.equal(targetHit(big, '회원 삼천사백 명의 탈퇴 이유를 모아서 안내를 고쳤어요'), true);
  assert.equal(targetHit(goal, '열심히 해서 마감을 지켰습니다'), false);
  // 숫자가 틀리면 넣지 않은 것
  assert.equal(targetHit(goal, '매일 아침 20분 점검을 만들어 마감을 이틀 앞당겼습니다'), false);
  assert.equal(targetHit(goal, ''), false);
});

test('숫자 없는 문장은 새 낱말이 절반쯤 들어 있으면 넣었다고 본다', () => {
  const t = retryTargets('저는 고객 문의를 처리했습니다.', '저는 고객 문의를 처리했습니다. 자주 묻는 질문을 모아 안내 문서를 새로 만들었습니다.');
  assert.equal(t.length, 1);
  assert.equal(t[0].numbers.length, 0);
  assert.equal(targetHit(t[0], '자주 묻는 질문으로 안내 문서를 만들었어요'), true);
  assert.equal(targetHit(t[0], '고객 문의를 열심히 처리했어요'), false);
});

test('첫 답이나 다듬은 답이 비었거나 거의 같으면 고르지 않는다', () => {
  assert.deepEqual(retryTargets('', IMPROVED), []);
  assert.deepEqual(retryTargets(FIRST, ''), []);
  assert.deepEqual(retryTargets(FIRST, FIRST), []);
});

test('숫자 표기 맞추기를 core에서 그대로 쓴다', () => {
  assert.equal(normalizeNumbers('삼천사백 명'), '3400 명');
  assert.deepEqual(numberValues('1,200명과 3천4백 명'), ['1200', '3400']);
});
