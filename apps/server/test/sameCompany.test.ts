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
  assert.deepEqual(careerTerms(['영업관리']), ['영업관리', '영업', 'sales operations', 'sales ops']);
  assert.deepEqual(careerTerms(['백엔드 개발자']), ['백엔드 개발자', '백엔드', 'backend', 'back-end']);
});

test('외국계는 한국 법인 이름만 같은 회사로 본다', () => {
  const strict = (c: string, q: string) => sameCompany(c, companyKey(q), true);
  assert.ok(strict('구글코리아(유)', '구글'));
  assert.ok(strict('네슬레코리아유한책임회사', '네슬레'));
  assert.ok(strict('지멘스헬시니어스(주)', '지멘스'));
  assert.ok(!strict('테슬라마그네틱스', '테슬라'));
  assert.ok(!strict('BMW 바바리안모터스', 'BMW'));
});

test('이름만 같은 작은 회사 공고 말투는 큰 회사 목록에서 뺀다', async () => {
  const { smallShopAd } = await import('../src/yio.ts');
  assert.ok(smallShopAd('물류팀 직원을 구인합니다.'));
  assert.ok(smallShopAd('주말 알바 급구'));
  assert.ok(!smallShopAd('2026 하반기 신입사원 채용'));
  assert.ok(!smallShopAd('[LINE] Backend Engineer 모집 (경력)'));
});
