import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PortfolioArgs, PortfolioDraft } from '@cc/core';
import { cleanDesign, cleanMasterPortfolio, cleanPortfolio, masterPortfolioPrompt, portfolioPrompt, portfolioSentences, withPortfolioSentences } from '../src/portfolio.ts';

const args: PortfolioArgs = {
  company: '모두투어',
  role: '제휴영업',
  postingText: '[주요업무] 제휴 채널 프로모션 기획, 파트너사 관리',
  research: '사업 숫자:\n- 3분기 매출 820억 원 [출처: 금융감독원 전자공시]',
  cards: [
    { id: 'a', title: '업셀링 제안 방식 바꾸기', detail: '페이히어 / 결과 제안 성공률 약 12% → 82.3% / 3개월 80건 이상 성사' },
    { id: 'b', title: '리드 주소 정리', detail: '쿠팡 / 리드 주소 약 23,492건 일괄 변환' },
  ],
};

const base = (o: Partial<PortfolioDraft> = {}): PortfolioDraft => ({
  claim: '제휴처의 숫자에서 다음 프로모션을 찾습니다',
  keyNumbers: [],
  headlines: { motive: '', tasks: '', plan: '' },
  motive: { facts: [], text: '' },
  tasks: [],
  profile: [],
  cases: [],
  plan: [],
  closing: '',
  design: { brand: '', accent: '' },
  ...o,
});

const kase = (o: Partial<PortfolioDraft['cases'][number]>): PortfolioDraft['cases'][number] => ({
  cardId: 'a',
  title: '제안 방식을 바꾸자, 12%가 82.3%가 됐습니다',
  visual: 'beforeAfter',
  before: { kicker: '이전', value: '12%', label: '같은 기능 설명' },
  after: { kicker: '이후', value: '82.3%', label: '업종별 패키지' },
  steps: [],
  numbers: [],
  context: '',
  note: '3개월 | 80건 이상 성사',
  tools: '',
  atCompany: '제휴처 고객이 반응하는 혜택을 먼저 확인하겠습니다.',
  ...o,
});

test('포트폴리오: 없는 경험과 지어낸 숫자가 든 사례는 버리고 번호를 다시 맞춘다', () => {
  const d = cleanPortfolio(
    base({
      cases: [kase({ cardId: 'zzz' }), kase({ title: '매출을 40% 올렸습니다' }), kase({}), kase({ cardId: 'b', title: '리드 23,492건을 정리했습니다', visual: 'numbers', before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, numbers: [{ value: '23,492건', label: '정제한 리드' }], note: '' })],
      keyNumbers: [
        { value: '82.3%', label: '파트너 맞춤 제안 성공률', caseNo: 3 },
        { value: '99%', label: '지어낸 숫자', caseNo: 3 },
        { value: '23,492건', label: '협력사 리드 데이터 정제', caseNo: 4 },
        { value: '82.3%', label: '빠진 사례', caseNo: 2 },
      ],
    }),
    args,
  );
  assert.equal(d.cases.length, 2);
  assert.deepEqual(d.keyNumbers.map((n) => [n.value, n.caseNo]), [['82.3%', 1], ['23,492건', 2]]);
});

test('포트폴리오: 회사 숫자는 회사 자료에 있고 출처가 맞을 때만 남긴다', () => {
  const d = cleanPortfolio(
    base({
      motive: {
        facts: [
          { value: '820억 원', label: '3분기 매출', source: '금융감독원 전자공시' },
          { value: '2배', label: '예약 유입', source: '금융감독원 전자공시' },
          { value: '820억 원', label: '3분기 매출', source: '어느 블로그' },
        ],
        text: '매출이 늘고 있습니다.',
      },
    }),
    args,
  );
  assert.deepEqual(d.motive.facts.map((f) => f.value), ['820억 원']);
});

test('포트폴리오: 입사 후 계획은 3, 6, 12개월 순서로 하나씩', () => {
  const d = cleanPortfolio(base({ plan: [{ when: '12개월', title: '', text: 'c' }, { when: '3개월', title: '', text: 'a' }, { when: '3개월', title: '', text: 'x' }, { when: '6개월', title: '', text: 'b' }] }), args);
  assert.deepEqual(d.plan.map((p) => p.text), ['a', 'b', 'c']);
});

test('포트폴리오: 말투 고칠 문장을 꺼냈다가 같은 자리에 다시 넣는다', () => {
  const d = base({ cases: [kase({})], motive: { facts: [], text: '동기' }, plan: [{ when: '3개월', title: '익히기', text: '계획' }], headlines: { motive: 'm', tasks: 't', plan: 'p' }, closing: '끝' });
  const texts = portfolioSentences(d).map((t) => `${t}!`);
  const back = withPortfolioSentences(d, texts);
  assert.equal(back.cases[0].title, `${d.cases[0].title}!`);
  assert.equal(back.cases[0].atCompany, `${d.cases[0].atCompany}!`);
  assert.equal(back.motive.text, '동기!');
  assert.equal(back.plan[0].text, '계획!');
  assert.equal(back.claim, `${d.claim}!`);
  assert.deepEqual(back.headlines, { motive: 'm!', tasks: 't!', plan: 'p!' });
  assert.equal(back.closing, '끝!');
  assert.equal(back.cases[0].context, '!');
});

test('포트폴리오: 프로필은 경험 목록에 있는 회사만, 한 일은 자료에 있는 말만', () => {
  const d = cleanPortfolio(base({ profile: [{ org: '페이히어', duties: ['업셀링 제안', '세금계산서 발행'] }, { org: '삼성전자', duties: ['영업'] }] }), args);
  assert.deepEqual(d.profile, [{ org: '페이히어', duties: ['업셀링 제안'] }]);
});

test('포트폴리오: 장 제목과 사례 설명의 숫자가 틀리면 그 칸만 비운다', () => {
  const d = cleanPortfolio(base({ headlines: { motive: '매출 40% 성장하는 회사', tasks: '해 봤습니다', plan: '' }, cases: [kase({ context: '하루 500건을 처리했습니다.' })] }), args);
  assert.equal(d.headlines.motive, '');
  assert.equal(d.headlines.tasks, '해 봤습니다');
  assert.equal(d.cases[0].context, '');
});

test('포트폴리오 프롬프트: 경험 id와 지어내지 말라는 규칙, 서류 말투 규칙을 넘긴다', () => {
  const p = portfolioPrompt(args);
  assert.match(p, /id=a \| 업셀링 제안 방식 바꾸기/);
  assert.match(p, /만들지 마세요/);
  assert.match(p, /서류 글 말투 규칙/);
  assert.match(p, /포트폴리오 글 규칙/);
  assert.doesNotMatch(p, /requirements/);
});

test('포트폴리오: 보충 줄의 숫자만 틀리면 사례는 남기고 그 줄만 비운다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ note: '4명 팀 | 3개월' })] }), args);
  assert.equal(d.cases.length, 1);
  assert.equal(d.cases[0].note, '');
});

test('포트폴리오: 보충 줄에서 자료에 없는 말만 든 조각은 빼고, 회사 이름을 두 번 붙이지 않는다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ note: '3개월 | 엑셀 | 80건 이상 성사', atCompany: '모두투어에서 제휴처 혜택을 먼저 보겠습니다.' })] }), args);
  assert.equal(d.cases[0].note, '3개월 | 80건 이상 성사');
  assert.equal(d.cases[0].atCompany, '제휴처 혜택을 먼저 보겠습니다.');
});

test('포트폴리오 회사 색: AI가 고른 색이 쓸 만하면 그 색, 회색이나 틀린 값이면 로고에서 찾은 색', () => {
  assert.deepEqual(cleanDesign({ brand: '#FEE500', accent: '#3C1E1E' }, '#fad801'), { brand: '#fee500', accent: '#3c1e1e' });
  assert.deepEqual(cleanDesign({ brand: '#888888', accent: '' }, '#fda11e'), { brand: '#fda11e', accent: '' });
  assert.deepEqual(cleanDesign({ brand: 'red', accent: 'red' }), { brand: '', accent: '' });
  assert.deepEqual(cleanDesign(undefined, '#367ef7'), { brand: '#367ef7', accent: '' });
  assert.deepEqual(cleanDesign({ brand: '#367ef7', accent: '#367EF7' }), { brand: '#367ef7', accent: '' });
});

test('포트폴리오 프롬프트: 로고에서 찾은 색을 AI에게 보여 준다', () => {
  assert.match(portfolioPrompt(args, '#fda11e'), /#fda11e/);
  assert.match(portfolioPrompt(args), /색을 찾지 못했어요/);
});

test('마스터 포트폴리오: 경험마다 사례를 남기고 7개로 자르지 않으며, 공고에 딸린 칸은 비운다', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, title: `경험 ${i}`, detail: `결과 ${i + 10}건` }));
  const a = { ...args, company: '', postingText: '', research: '', cards: many };
  const d = cleanMasterPortfolio(
    {
      claim: '데이터로 제안을 바꿔 왔습니다',
      keyNumbers: [{ value: '10건', label: '처리', caseNo: 1 }],
      cases: many.map((c, i) => ({ cardId: c.id, title: `${i + 10}건을 처리했습니다`, visual: 'numbers' as const, before: { kicker: '', value: '', label: '' }, after: { kicker: '', value: '', label: '' }, steps: [], numbers: [{ value: `${i + 10}건`, label: '처리' }], context: '', note: '', tools: '' })),
      profile: [],
    },
    a,
  );
  assert.equal(d.cases.length, 9);
  assert.deepEqual([d.motive.text, d.tasks.length, d.plan.length, d.design.brand], ['', 0, 0, '']);
  assert.doesNotMatch(masterPortfolioPrompt(a), /지원하는 회사/);
});

test('포트폴리오: 사례 칸의 가운뎃점 묶기는 쉼표로 바꾼다', () => {
  const d = cleanPortfolio(base({ cases: [kase({ visual: 'items', steps: ['원장·지사장 자료', '홍보물'] })] }), args);
  assert.deepEqual(d.cases[0].steps, ['원장, 지사장 자료', '홍보물']);
});
