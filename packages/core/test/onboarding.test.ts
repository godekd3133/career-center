import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familiesOf, motivationExample, ONBOARDING_STEPS, ROLE_FAMILIES, toolSuggestions } from '../src/index.ts';

test('직군: 개발 말고도 영업관리 같은 직무를 고를 수 있다', () => {
  const sales = ROLE_FAMILIES.find((f) => f.id === 'sales')!;
  assert.ok(sales.roles.includes('영업관리'));
  assert.ok(ROLE_FAMILIES.length >= 15);
  assert.equal(ONBOARDING_STEPS.find((s) => s.id === 'roles')!.kind, 'roles');
  // 직군 이름과 직무 이름에 가운뎃점을 쓰지 않는다
  for (const f of ROLE_FAMILIES) for (const t of [f.label, ...f.roles, ...f.tools]) assert.ok(!t.includes('·'), t);
});

test('추천: 고른 직무의 직군에 맞는 도구와 예시 문장', () => {
  assert.deepEqual(familiesOf(['영업관리']).map((f) => f.id), ['sales']);
  assert.ok(toolSuggestions(['영업관리']).includes('CRM'));
  assert.ok(!toolSuggestions(['영업관리']).includes('Git'));
  assert.ok(toolSuggestions(['영업관리', '백엔드 개발']).includes('Git'));
  assert.match(motivationExample(['영업관리']), /영업/);
  assert.equal(toolSuggestions(['직접 쓴 직무']).length, 0);
});
