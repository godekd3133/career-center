import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isExperiencedStage, salaryShouldClose, SALARY_LOOKUPS, SalaryReview, TITLE_OFFER_CHECKS } from '../src/index.ts';

test('salaryShouldClose: 두 번은 주고받고, 세 번이면 끝낸다', () => {
  assert.equal(salaryShouldClose(1, true), false, '한 번만에 끝내지 않는다');
  assert.equal(salaryShouldClose(2, true), true);
  assert.equal(salaryShouldClose(2, false), false);
  assert.equal(salaryShouldClose(3, false), true);
});

test('isExperiencedStage: 경력 단계만', () => {
  assert.equal(isExperiencedStage('senior'), true);
  assert.equal(isExperiencedStage('junior'), true);
  assert.equal(isExperiencedStage('new-grad'), false);
  assert.equal(isExperiencedStage(''), false);
});

test('안내 문구: 연봉 숫자를 지어 넣지 않고, 막연한 말이나 가운뎃점이 없다', () => {
  const all = [...SALARY_LOOKUPS.map((l) => `${l.name} ${l.how}`), ...TITLE_OFFER_CHECKS].join('\n');
  assert.doesNotMatch(all, /\d+\s*(만|천|억)\s*원/);
  assert.doesNotMatch(all, /·|근거|증거|기준/);
});

test('SalaryReview: good이 없어도 받는다', () => {
  const r = SalaryReview.parse({ headline: 'h', fix: { quote: 'q', point: 'p', after: 'a' } });
  assert.equal(r.good, '');
});
