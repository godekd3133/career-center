import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { zipOf } from './zip.ts';

// 실제 키와 운영 데이터 폴더를 쓰지 않는다. 국민연금과 DART 호출은 아래 가짜가 답한다
process.env.CC_DATA_HOME = await mkdtemp(join(tmpdir(), 'cc-company-test-'));
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'YIO_API_ORIGIN', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
process.env.DATA_GO_KR_KEY = 'test+key/=';
process.env.DART_API_KEY = 'dart-test';
// 국민연금과 DART에 없는 회사는 원문 읽기 서버(채용 사이트 회사 소개)에 묻는다
process.env.READER_ORIGIN = 'https://reader.test';
process.env.READER_TOKEN = 'reader-token';

const nps = (items: object[], total = items.length) => ({ response: { header: { resultCode: '00', resultMsg: 'NORMAL_CODE' }, body: { items: items.length ? { item: items } : '', totalCount: total } } });
const row = (wkplNm: string, seq: number, ym: string, bzowrRgstNo: string, addr: string) => ({ seq, wkplNm, bzowrRgstNo, dataCrtYm: ym, ldongAddrMgplDgCd: '11', ldongAddrMgplSgguCd: '680', wkplRoadNmDtlAddr: addr, wkplStylDvcd: '1' });
const YMS = Array.from({ length: 13 }, (_, i) => String(202608 - (i < 8 ? i : i + 92)));
const BAGEL = YMS.map((ym, i) => row('(주)베이글코드', 1000 + i, ym, '220880****', '서울특별시 중구 세종대로'));
const NC_OLD = ['202602', '202601', '202512', '202511', '202510', '202509'].map((ym, i) => row('엔씨소프트(주)', 5000 + i, ym, '220814****', '서울특별시 강남구 테헤란로'));
const NC_NEW = ['202608', '202607', '202606', '202605', '202604', '202603'].map((ym, i) => row('주식회사 엔씨', 6000 + i, ym, '220814****', '경기도 성남시 분당구 대왕판교로644번길'));
const SEARCH: Record<string, object[]> = {
  // 13달치 중 2026-06 줄이 이름 검색에서 빠져 온다 (같은 사업자 검색으로 다시 채운다). 최근 12달만 쓴다
  베이글코드: BAGEL.filter((r) => r.dataCrtYm !== '202606'),
  // 이름을 바꾼 회사: 옛 이름 사업장은 2026-02에서 끝난다
  엔씨소프트: [...NC_OLD, row('(주)국보디자인/상용/엔씨소프트 글로벌 RDI센터 신축공사', 7000, '202608', '101010****', '경기도 성남시')],
  한빛: [row('(주)한빛', 2000, '202608', '111110****', '서울특별시 강남구 테헤란로'), row('주식회사 한빛', 3000, '202608', '222220****', '부산광역시 해운대구 센텀로'), row('한빛소프트', 4000, '202608', '333330****', '서울특별시 구로구')],
};
// 같은 사업자 검색(이름 일부와 사업자번호 앞 6자리)이 돌려주는 줄
const ALL_ROWS = [...BAGEL, ...NC_OLD, ...NC_NEW, ...(SEARCH.한빛 as ReturnType<typeof row>[])];
const DETAIL = (seq: number) => ({ jnngpCnt: seq >= 6000 ? 3453 : seq >= 5000 ? 3379 : seq >= 3000 ? 12 : seq >= 2000 ? 40 : 180 - (seq - 1000), vldtVlKrnNm: '게임 소프트웨어 개발 및 공급업', adptDt: '20120101' });
const MONTH = (seq: number) => ({ nwAcqzrCnt: seq >= 1000 && seq < 1013 ? 3 : 1, lssJnngpCnt: 2 });

const filler = Array.from({ length: 1200 }, (_, i) => `<list><corp_code>9${String(i).padStart(7, '0')}</corp_code><corp_name>기타회사${i}</corp_name><stock_code> </stock_code></list>`).join('');
const CORP_XML = `<result><list><corp_code>00000777</corp_code><corp_name>베이글코드</corp_name><stock_code> </stock_code></list>${filler}</result>`;

const calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  if (url.hostname === 'apis.data.go.kr') {
    calls.push(url.pathname.split('/').pop()!);
    // 키는 인코딩한 채로 한 번만 붙어야 한다
    assert.equal(url.searchParams.get('serviceKey'), 'test+key/=');
    const op = url.pathname.split('/').pop();
    const seq = Number(url.searchParams.get('seq'));
    if (op === 'getBassInfoSearchV2') {
      const term = url.searchParams.get('wkplNm') ?? '';
      const bz = url.searchParams.get('bzowrRgstNo');
      const all = bz ? ALL_ROWS.filter((r) => r.wkplNm.includes(term) && r.bzowrRgstNo.startsWith(bz)) : (SEARCH[term] ?? []);
      const page = Number(url.searchParams.get('pageNo'));
      return json(nps(page === 1 ? all : [], all.length));
    }
    if (op === 'getDetailInfoSearchV2') return json(nps([DETAIL(seq)]));
    if (op === 'getPdAcctoSttusInfoSearchV2') return json(nps([MONTH(seq)]));
  }
  if (url.hostname === 'opendart.fss.or.kr') {
    calls.push(url.pathname.split('/').pop()!);
    assert.equal(url.searchParams.get('crtfc_key'), 'dart-test');
    if (url.pathname.endsWith('corpCode.xml')) return new Response(zipOf('CORPCODE.xml', CORP_XML));
    if (url.pathname.endsWith('company.json'))
      return json({ status: '000', corp_name: '주식회사 베이글코드', ceo_nm: '김대표', est_dt: '20120301', hm_url: 'www.bagelcode.com', adres: '서울특별시 중구 세종대로 136', bizr_no: '2208801234', corp_cls: 'E' });
    if (url.pathname.endsWith('fnlttSinglAcnt.json')) {
      const year = Number(url.searchParams.get('bsns_year'));
      if (year !== new Date().getFullYear() - 1) return json({ status: '013', message: '조회된 데이타가 없습니다.' });
      return json({ status: '000', list: [{ fs_div: 'OFS', sj_div: 'IS', account_nm: '매출액', thstrm_amount: '150,000,000,000', frmtrm_amount: '120,000,000,000', bfefrmtrm_amount: '' }, { fs_div: 'OFS', sj_div: 'IS', account_nm: '영업이익', thstrm_amount: '20,000,000,000', frmtrm_amount: '-1,000,000,000', bfefrmtrm_amount: '' }] });
    }
  }
  if (url.hostname === 'reader.test' && url.pathname === '/v1/company') {
    calls.push('reader');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer reader-token');
    const facts = { industry: null, ceo: null, founded: null, address: null, business: null, revenue: null };
    if (url.searchParams.get('name') === '(주)작은회사')
      return json({
        homepage: 'http://small.example',
        logo: null,
        size: '중소기업',
        employees: 3,
        factSets: [
          // 잡코리아에 이름만 같은 다른 지역 회사가 있다
          { site: 'jobkorea', url: 'https://www.jobkorea.co.kr/Company/1', employees: 50, facts: { ...facts, industry: '건설업', ceo: '박다른', address: '서울 강남구 언주로' } },
          { site: 'saramin', url: 'https://www.saramin.co.kr/x', employees: 3, facts: { ...facts, industry: '경영 컨설팅업', ceo: '김연주', founded: '20250306', address: '인천 남동구 미래로 6', business: '경영 컨설팅', revenue: '3,774만원' } },
        ],
      });
    return json({ homepage: null, logo: null, size: null, employees: null, factSets: [] });
  }
  if (url.hostname === '127.0.0.1') return realFetch(input, init);
  throw new Error(`unexpected fetch ${url}`);
}) as typeof fetch;

const { app } = await import('../src/index.ts');
let server: Server;
let base = '';
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  globalThis.fetch = realFetch;
});
const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, body: (await r.json()) as any };
};

test('회사 정보: 국민연금과 DART가 한 회사로 맞으면 둘을 합쳐 준다', async () => {
  const { status, body } = await get(`/api/company?name=${encodeURIComponent('㈜베이글코드')}`);
  assert.equal(status, 200);
  assert.equal(body.status, 'found');
  const info = body.info;
  assert.deepEqual(info.sources, ['nps', 'dart']);
  assert.equal(info.employees, 180);
  assert.equal(info.asOf, '2026-08');
  assert.equal(info.months.length, 12);
  // 이름 검색에서 빠진 달도 같은 사업자 검색으로 채운다
  assert.ok(info.months.some((m: { ym: string }) => m.ym === '2026-06'));
  assert.equal(info.hires12, 36);
  assert.equal(info.leaves12, 24);
  assert.equal(info.industry, '게임 소프트웨어 개발 및 공급업');
  assert.equal(info.ceo, '김대표');
  assert.equal(info.founded, '20120301');
  assert.equal(info.homepage, 'https://www.bagelcode.com/');
  assert.equal(info.listed, null);
  assert.equal(info.address, '서울특별시 중구 세종대로 136');
  const y = new Date().getFullYear() - 1;
  assert.deepEqual(info.finance, [
    { year: y, revenue: 150_000_000_000, operatingProfit: 20_000_000_000, netIncome: null },
    { year: y - 1, revenue: 120_000_000_000, operatingProfit: -1_000_000_000, netIncome: null },
  ]);
});

test('회사 정보: 이름을 바꾼 회사는 같은 사업자의 새 사업장으로 이어 붙인다', async () => {
  const { body } = await get(`/api/company?name=${encodeURIComponent('엔씨소프트')}`);
  assert.equal(body.status, 'found');
  assert.equal(body.info.name, '주식회사 엔씨');
  assert.equal(body.info.asOf, '2026-08');
  assert.equal(body.info.employees, 3453);
  assert.equal(body.info.months.length, 12);
  assert.equal(body.info.months.at(-1).ym, '2025-09');
});

test('회사 보고서: AI를 고르기 전이면 막고, 이름이 같은 회사가 여러 곳이면 AI에 묻지 않고 먼저 고르게 한다', async () => {
  const post = (body: object) => fetch(`${base}/api/company/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await post({ provider: 'demo', name: '베이글코드' })).status, 403);
  const many = await post({ provider: 'claude-subscription', name: '한빛' });
  assert.equal(many.status, 409);
  assert.match(((await many.json()) as { error: string }).error, /골라 주세요/);
});

test('회사 정보: 다시 물으면 저장해 둔 답을 써서 바깥에 묻지 않는다', async () => {
  calls.length = 0;
  const { body } = await get(`/api/company?name=${encodeURIComponent('베이글코드')}`);
  assert.equal(body.status, 'found');
  assert.deepEqual(calls, []);
});

test('회사 정보: 이름이 같은 곳이 여러 곳이면 후보를 주고, 고른 곳으로 다시 묻는다', async () => {
  const many = await get(`/api/company?name=${encodeURIComponent('한빛')}`);
  assert.equal(many.body.status, 'many');
  assert.equal(many.body.total, 2);
  const cands = many.body.candidates as { id: string; name: string; address: string; employees: number }[];
  assert.deepEqual(cands.map((c) => [c.name, c.address, c.employees]), [
    ['(주)한빛', '서울특별시 강남구 테헤란로', 40],
    ['주식회사 한빛', '부산광역시 해운대구 센텀로', 12],
  ]);
  const picked = await get(`/api/company?name=${encodeURIComponent('한빛')}&pick=${encodeURIComponent(cands[1].id)}`);
  assert.equal(picked.body.status, 'found');
  assert.equal(picked.body.info.name, '주식회사 한빛');
  assert.equal(picked.body.info.employees, 12);
  assert.deepEqual(picked.body.info.sources, ['nps']);
  // 모르는 후보를 고르면 다시 후보를 준다
  assert.equal((await get(`/api/company?name=${encodeURIComponent('한빛')}&pick=nps:nope`)).body.status, 'many');
});

test('회사 정보: 어디에도 없으면 none, 이름이 비면 400', async () => {
  assert.deepEqual((await get(`/api/company?name=${encodeURIComponent('없는회사')}`)).body, { status: 'none' });
  assert.equal((await get('/api/company?name=')).status, 400);
});

test('회사 정보: 국민연금과 DART에 없으면 채용 사이트 회사 소개에 적힌 것을 준다', async () => {
  const { body } = await get(`/api/company?name=${encodeURIComponent('(주)작은회사')}&location=${encodeURIComponent('인천 남동구')}`);
  assert.equal(body.status, 'found');
  assert.deepEqual(body.info.sources, ['site']);
  assert.equal(body.info.industry, '경영 컨설팅업');
  assert.equal(body.info.ceo, '김연주');
  assert.equal(body.info.founded, '20250306');
  assert.equal(body.info.employees, 3);
  assert.equal(body.info.asOf, null);
  assert.equal(body.info.business, '경영 컨설팅');
  assert.equal(body.info.revenueText, '3,774만원');
  assert.equal(body.info.homepage, 'http://small.example/');
  // 공고 지역을 모르면 주소로 가리지 못해 첫 회사 소개를 쓴다, 다른 시도뿐이면 없음
  assert.equal((await get(`/api/company?name=${encodeURIComponent('(주)작은회사')}`)).body.info.ceo, '박다른');
  // 주소가 모두 다른 시도면 후보로 주고, 고른 것으로 다시 묻는다
  const far = (await get(`/api/company?name=${encodeURIComponent('(주)작은회사')}&location=${encodeURIComponent('부산 해운대구')}`)).body;
  assert.equal(far.status, 'many');
  assert.deepEqual(far.candidates.map((c: any) => [c.id, c.address]), [['site:jobkorea', '서울 강남구 언주로'], ['site:saramin', '인천 남동구 미래로 6']]);
  const chosen = (await get(`/api/company?name=${encodeURIComponent('(주)작은회사')}&location=${encodeURIComponent('부산 해운대구')}&pick=site:saramin`)).body;
  assert.equal(chosen.status, 'found');
  assert.equal(chosen.info.ceo, '김연주');
});
