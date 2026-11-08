import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchDart, matchNps, normalizeCompany, sameBusiness, searchTerm, type DartCorp, type NpsSite } from '../src/company/match.ts';
import { parseFinance, unzipFirst, parseCorpCodes, homepageUrl } from '../src/company/sources.ts';
import { zipOf } from './zip.ts';

const site = (wkplNm: string, address = '서울특별시 강남구 테헤란로', bzowrRgstNo = '123450****'): NpsSite => ({ seq: 1, wkplNm, bzowrRgstNo, dataCrtYm: '202608', address, wkplStylDvcd: '1' });
const corp = (corpName: string, corpCode = '00000001'): DartCorp => ({ corpCode, corpName, stockCode: '' });

test('이름 맞추기: 회사 형태, 영어 괄호, 공백과 문장부호를 뗀다', () => {
  assert.equal(normalizeCompany('(주)베이글코드'), '베이글코드');
  assert.equal(normalizeCompany('주식회사 카카오뱅크'), '카카오뱅크');
  assert.equal(normalizeCompany('㈜쿡앱스(CookApps)'), '쿡앱스');
  assert.equal(normalizeCompany('주식회사 카카오스타일 (Kakao Style Corp.)'), '카카오스타일');
  assert.equal(normalizeCompany('유한회사 스마일-게이트'), '스마일게이트');
  assert.equal(normalizeCompany('（주）동영조경'), '동영조경');
  assert.equal(normalizeCompany('NHN Corp.'), 'nhncorp');
  assert.equal(searchTerm('(주)쿡앱스(CookApps)'), '쿡앱스');
  assert.equal(searchTerm('주식회사 카카오 뱅크'), '카카오 뱅크');
});

test('국민연금 사업장: 정확히 같은 이름만, 여러 곳이면 고르지 않는다', () => {
  const items = [site('주식회사카카오뱅크'), site('주식회사 카카오'), site('(주)카카오게임즈'), site('카카오토 주식회사')];
  const one = matchNps('(주)카카오', items);
  assert.equal(one.kind, 'one');
  assert.equal(one.kind === 'one' && one.item.wkplNm, '주식회사 카카오');
  assert.equal(matchNps('카카오모빌리티', items).kind, 'none');
  const many = matchNps('한빛', [site('(주)한빛', '서울'), site('주식회사 한빛', '부산'), site('한빛소프트')]);
  assert.equal(many.kind, 'many');
  assert.equal(many.kind === 'many' && many.items.length, 2);
  assert.equal(matchNps('(주)', items).kind, 'none');
});

test('DART 기업: 같은 규칙으로 맞춘다', () => {
  const list = [corp('카카오뱅크', '1'), corp('카카오', '2'), corp('카카오게임즈', '3')];
  const r = matchDart('주식회사 카카오뱅크', list);
  assert.equal(r.kind === 'one' && r.item.corpCode, '1');
  assert.equal(matchDart('카카오', [...list, corp('(주)카카오', '9')]).kind, 'many');
});

test('사업자번호 앞자리로 같은 회사인지 본다', () => {
  assert.equal(sameBusiness('3758800197', '375880****'), true);
  assert.equal(sameBusiness('1118800197', '375880****'), false);
  assert.equal(sameBusiness(null, '375880****'), null);
  assert.equal(sameBusiness('3758800197', ''), null);
});

test('DART 재무: 연결이 있으면 연결, 3년치를 해마다 나눈다', () => {
  const rows = [
    { fs_div: 'OFS', sj_div: 'IS', account_nm: '매출액', thstrm_amount: '1', frmtrm_amount: '1', bfefrmtrm_amount: '1' },
    { fs_div: 'CFS', sj_div: 'BS', account_nm: '자산총계', thstrm_amount: '9', frmtrm_amount: '9', bfefrmtrm_amount: '9' },
    { fs_div: 'CFS', sj_div: 'IS', account_nm: '매출액', thstrm_amount: '3,000', frmtrm_amount: '2,000', bfefrmtrm_amount: '' },
    { fs_div: 'CFS', sj_div: 'IS', account_nm: '영업이익(손실)', thstrm_amount: '-100', frmtrm_amount: '50', bfefrmtrm_amount: '-' },
    { fs_div: 'CFS', sj_div: 'IS', account_nm: '당기순이익(손실)', thstrm_amount: '70', frmtrm_amount: '40', bfefrmtrm_amount: '' },
  ];
  assert.deepEqual(parseFinance(rows, 2025), [
    { year: 2025, revenue: 3000, operatingProfit: -100, netIncome: 70 },
    { year: 2024, revenue: 2000, operatingProfit: 50, netIncome: 40 },
  ]);
});

test('DART 기업 목록 zip을 풀고 읽는다', () => {
  const xml = '<result><list><corp_code>00000001</corp_code><corp_name>굿앤엘에스 &amp; 코</corp_name><stock_code> </stock_code></list></result>';
  assert.deepEqual(parseCorpCodes(unzipFirst(zipOf('CORPCODE.xml', xml)).toString('utf8')), [{ corpCode: '00000001', corpName: '굿앤엘에스 & 코', stockCode: '' }]);
});

test('홈페이지 주소: 앞에 https를 붙이고 이상한 값은 버린다', () => {
  assert.equal(homepageUrl('www.kakaocorp.com'), 'https://www.kakaocorp.com/');
  assert.equal(homepageUrl('http://a.co.kr/x'), 'http://a.co.kr/x');
  assert.equal(homepageUrl('javascript:alert(1)'), null);
  assert.equal(homepageUrl(' '), null);
  assert.equal(homepageUrl('없음'), null);
});
