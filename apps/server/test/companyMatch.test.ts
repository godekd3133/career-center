import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, hangulReading, headOffice, inPostingArea, renamedTo, matchDart, matchNps, normalizeCompany, sameBusiness, searchTerm, type DartCorp, type NpsSite } from '../src/company/match.ts';
import { parseFinance, unzipFirst, parseCorpCodes, homepageUrl } from '../src/company/sources.ts';
import { zipOf } from './zip.ts';

const site = (wkplNm: string, address = '서울특별시 강남구 테헤란로', bzowrRgstNo = '123450****', wkplStylDvcd = '1'): NpsSite => ({ seq: 1, wkplNm, bzowrRgstNo, dataCrtYm: '202608', address, wkplStylDvcd });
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
  const many = matchNps('한빛', [site('(주)한빛', '서울', '111110****'), site('주식회사 한빛', '부산', '222220****'), site('한빛소프트')]);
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

test('국민연금 사업장: 사업자번호가 같으면 한 회사, 공고 지역에 있는 곳을 대표로', () => {
  const r = matchNps('(주)넵튠', [site('주식회사 넵튠', '경기도 성남시 분당구', '111110****'), site('(주)넵튠', '서울특별시 강남구', '111110****')], '서울 강남구');
  assert.equal(r.kind === 'one' && r.item.address, '서울특별시 강남구');
});

test('국민연금 사업장: 다른 회사가 여러 곳이면 공고 지역, 법인 순으로 좁힌다', () => {
  const items = [site('(주)엔이에스', '충청북도 청주시', '111110****'), site('(주)엔이에스', '경기도 화성시', '222220****'), site('엔이에스', '경상남도 김해시', '333330****')];
  const byArea = matchNps('㈜엔이에스', items, '충북 청주시 청원구');
  assert.equal(byArea.kind === 'one' && byArea.item.bzowrRgstNo, '111110****');
  // 공고 지역이 둘 이상에 걸치면 여러 곳 그대로
  assert.equal(matchNps('㈜엔이에스', items, '서울').kind, 'many');
  // 전남광주는 광주광역시와 전라남도 둘 다
  assert.equal(matchNps('엔이에스', [site('엔이에스', '광주광역시 동구', '1'), site('엔이에스', '부산광역시', '2')], '전남광주 동구').kind, 'one');
  const corp = matchNps('(주)하랑', [site('(주)하랑', '경기도', '111110****', '1'), site('하랑', '경기도', '222220****', '2')], '경기');
  assert.equal(corp.kind === 'one' && corp.item.wkplStylDvcd, '1');
});

test('국민연금 사업장: 공사 현장 사업장은 빼고 본다', () => {
  assert.equal(matchNps('세움', [site('(주)세움/일용/여천천 정원화 사업'), site('(주)거석건업-(상용)세움')]).kind, 'none');
  assert.equal(matchNps('(주)상용차', [site('주식회사 상용차')]).kind, 'one');
});

test('영문 약자를 한글로 읽은 이름', () => {
  assert.equal(hangulReading('DB손해보험(주)'), '디비손해보험');
  assert.equal(hangulReading('㈜쌍용C&B'), '쌍용씨앤비');
  assert.equal(hangulReading('푸른IT'), '푸른아이티');
  assert.equal(hangulReading('LIE'), null);
  assert.equal(hangulReading('베이글코드'), null);
});

test('로고: 하위 주소의 본 회사 주소', async () => {
  const { parentHomepage } = await import('../src/logos.ts');
  assert.equal(parentHomepage('https://kr.kpmg.com'), 'https://www.kpmg.com');
  assert.equal(parentHomepage('https://recruit.samsung.co.kr'), 'https://www.samsung.co.kr');
  assert.equal(parentHomepage('https://www.bagelcode.com'), null);
  assert.equal(parentHomepage('https://naver.co.kr'), null);
});

test('주소가 공고 지역인지', () => {
  assert.equal(inPostingArea('인천 남동구 미래로 6', '인천 남동구'), true);
  assert.equal(inPostingArea('서울 강남구 언주로', '인천'), false);
  assert.equal(inPostingArea('경남 창원시 마산회원구', '경남 창원시'), true);
  assert.equal(inPostingArea('경상남도 창원시', '경남'), true);
  assert.equal(inPostingArea('광주 동구', '전남광주 동구'), true);
  assert.equal(inPostingArea(null, '서울'), null);
  assert.equal(inPostingArea('서울 강남구', ''), null);
});

test('이름을 바꾼 회사는 지금 이름으로', () => {
  assert.equal(renamedTo('기아자동차(주)'), '기아');
  assert.equal(renamedTo('LG상사'), 'LX인터내셔널');
  assert.equal(renamedTo('기아'), null);
});

test('잘린 괄호와 지점 이름', () => {
  assert.equal(cleanName('베네펀㈜(benefun Co'), '베네펀(주)');
  assert.equal(cleanName('㈜쿡앱스(CookApps)'), '(주)쿡앱스(CookApps)');
  assert.equal(headOffice('신진마스타대구경북영업소'), '신진마스타');
  assert.equal(headOffice('(주)한빛 서울지점'), '(주)한빛');
  assert.equal(headOffice('넥슨'), null);
  assert.equal(headOffice('부산지점'), null);
});
