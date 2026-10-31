import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameCompany } from '../src/yio.ts';
import { companyKey } from '../src/logos.ts';

test('같은 회사와 계열사는 남기고, 이름만 비슷한 다른 회사는 뺀다', () => {
  const same = (c: string, q: string) => sameCompany(c, companyKey(q));
  assert.ok(same('(주)우아한형제들', '우아한형제들'));
  assert.ok(same('구글(Google)', '구글'));
  assert.ok(same('기아자동차', '기아'));
  assert.ok(same('(주)넥슨코리아', '넥슨'));
  assert.ok(!same('기아자동차도마대리점', '기아'));
  assert.ok(!same('넥슨상사(주)', '넥슨'));
  assert.ok(!same('메타전시기획', '메타'));
  assert.ok(!same('오라클피부과의원', '오라클'));
});

test('회사 채용 사이트 검색어: 직무 이름을 조금 넓힌다', async () => {
  const { careerTerms } = await import('../src/yio.ts');
  assert.deepEqual(careerTerms(['영업관리']), ['영업관리', '영업']);
  assert.deepEqual(careerTerms(['백엔드 개발자']), ['백엔드 개발자', '백엔드']);
});
