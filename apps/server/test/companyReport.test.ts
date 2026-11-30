import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCompanyReport, companyFacts, companyReportPrompt, unknownCompanyPrompt, wonText } from '../src/company/report.ts';
import type { CompanyInfo } from '../src/company/index.ts';

const info = (over: Partial<CompanyInfo> = {}): CompanyInfo => ({
  name: '주식회사 크래프톤',
  employees: 1874,
  asOf: '2026-08',
  hires12: 482,
  leaves12: 537,
  months: [
    { ym: '2026-08', employees: 1874, hires: 27, leaves: 34 },
    { ym: '2026-01', employees: 1943, hires: 40, leaves: 158 },
    { ym: '2025-12', employees: 2072, hires: 50, leaves: 20 },
    { ym: '2025-09', employees: 1950, hires: 30, leaves: 25 },
  ],
  industry: '응용 소프트웨어 개발 및 공급업',
  address: null,
  ceo: null,
  founded: '20070326',
  homepage: null,
  listed: '유가증권시장 상장',
  finance: [
    { year: 2025, revenue: 3_326_600_000_000, operatingProfit: 1_054_400_000_000, netIncome: 733_700_000_000 },
    { year: 2024, revenue: 2_709_800_000_000, operatingProfit: 1_182_500_000_000, netIncome: null },
  ],
  business: null,
  revenueText: null,
  sources: ['nps', 'dart'],
  ...over,
});

test('회사 보고서 자료: 변화와 비율을 미리 계산해 넘긴다', () => {
  const f = companyFacts(info());
  assert.match(f, /2025-09 1,950명 → 2026-08 1,874명 \(-76명, -3\.9%\)/);
  assert.match(f, /달별 직원 수\(오래된 달부터\): 1950, 2072, 1943, 1874/);
  assert.match(f, /퇴사 비율 약 27%/);
  assert.match(f, /퇴사가 눈에 띄게 많았던 달: 2026-01 158명/);
  assert.match(f, /2024년: 매출 2조 7,098억원, 영업이익 1조 1,825억원, 영업이익률 43\.6%/);
  assert.match(f, /2024년 → 2025년: 매출 \+22\.8%, 영업이익 -10\.8%/);
  assert.match(companyReportPrompt(info(), '서버 개발자'), /"서버 개발자" 공고/);
});

test('회사 보고서 자료: 평소와 비슷한 달은 눈에 띄는 달로 넘기지 않고, 없는 자료는 빼고 넘긴다', () => {
  const f = companyFacts(info({ months: [{ ym: '2026-08', employees: 173, hires: 2, leaves: 6 }, { ym: '2026-07', employees: 175, hires: 6, leaves: 4 }], finance: [], employees: 173, hires12: 8, leaves12: 10 }));
  assert.doesNotMatch(f, /눈에 띄게/);
  assert.doesNotMatch(f, /전자공시/);
  const noNps = companyFacts(info({ employees: null, hires12: null, leaves12: null, months: [] }));
  assert.doesNotMatch(noNps, /국민연금/);
});

test('회사 보고서 다듬기: 자료가 없는 칸은 비우고 목록은 3개까지', () => {
  const r = cleanCompanyReport(
    { headline: ' 한 줄 ', money: '돈 이야기', people: '사람 이야기', good: ['a', ' ', 'b', 'c', 'd'], watch: [], ask: [{ question: '질문', why: '이유' }, { question: ' ', why: 'x' }] },
    info({ employees: null, finance: [] }),
  );
  assert.equal(r.headline, '한 줄');
  assert.equal(r.money, '');
  assert.equal(r.people, '');
  assert.deepEqual(r.good, ['a', 'b', 'c']);
  assert.deepEqual(r.ask, [{ question: '질문', why: '이유' }]);
});

test('원 단위 금액 글자', () => {
  assert.equal(wonText(3_326_600_000_000), '3조 3,266억원');
  assert.equal(wonText(-1_000_000_000), '-10억원');
  assert.equal(wonText(1_000_000_000_000), '1조원');
});

test('공개 자료가 없는 회사의 보고서: 공고 글만 넘기고 짐작하지 않게 한다', () => {
  const p = unknownCompanyPrompt('킹크로치', '서울 강남구', '마케터', '주요 업무  SNS 운영\n\n우대 사항 디자인 툴');
  assert.match(p, /"마케터" 공고/);
  assert.match(p, /근무 지역은 서울 강남구/);
  assert.match(p, /\[공고 글\]\n<posting>\n주요 업무 SNS 운영 우대 사항 디자인 툴\n<\/posting>/);
  assert.match(p, /공개 자료를 찾지 못했어요/);
  assert.match(unknownCompanyPrompt('킹크로치', '', '', ''), /공고 글도 받지 못했어요/);
  assert.equal(unknownCompanyPrompt('a', '', '', 'x'.repeat(9000)).includes('x'.repeat(4001)), false);
});
