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
for (const k of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY', 'READER_ORIGIN', 'YIO_API_ORIGIN', 'CC_ALLOWED_HOSTS', 'CC_PUBLIC', 'CC_RATE_LIMIT']) process.env[k] = '';
process.env.CC_API_HOST = '127.0.0.1';
process.env.DATA_GO_KR_KEY = 'test+key/=';
process.env.DART_API_KEY = 'dart-test';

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
