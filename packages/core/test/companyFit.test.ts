import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyFitArgs, fitChoices, fitMinutesLeft, FIT_TOTAL_MINUTES, fitResearchText, type CompanyFit, type Goal } from '../src/index.ts';

const goal = {
  company: '토스',
  role: '프로덕트 디자이너',
  postingText: '송금 경험을 설계합니다',
  research: {
    companySummary: '송금과 결제 앱을 만들어요',
    talentTraits: [{ trait: '빠른 실행', description: '작게 내고 고친다', evidence: '', verified: true }],
    roleExpectations: ['데이터를 보고 화면을 고치기'],
    pastQuestions: [],
    products: [{ name: '토스뱅크', isNew: false, note: '인터넷 은행', when: null, source: '', url: null }],
    sources: [],
    caveats: '',
  },
} as Pick<Goal, 'company' | 'role' | 'postingText' | 'research'>;

test('걸리는 시간: 처음엔 약 20분, 끝낸 단계는 뺀다', () => {
  assert.equal(FIT_TOTAL_MINUTES, 20);
  assert.equal(fitMinutesLeft(['read']), 17);
  assert.equal(fitMinutesLeft(['read', 'pick', 'write']), 0);
});

test('회사 알아보기 결과를 확인한 것만 글로', () => {
  const t = fitResearchText(goal);
  assert.match(t, /회사가 하는 일: 송금과 결제 앱/);
  assert.match(t, /토스뱅크\(인터넷 은행\)/);
  assert.match(t, /이 직무에 바라는 것: 데이터를 보고/);
  assert.equal(fitResearchText({ research: undefined }), '');
});

test('보낼 값: 카드는 적힌 것만 한 줄로, 포트폴리오는 잘라서', () => {
  const a = companyFitArgs(goal, [{ id: 'c', title: '앱 리뉴얼', org: '부트캠프', period: '2026', situation: '이탈이 많았다', action: '첫 화면을 다시 그렸다', result: '', skills: ['Figma'] }], 'x'.repeat(9000));
  assert.equal(a.cards[0].title, '앱 리뉴얼');
  assert.match(a.cards[0].detail, /한 일 첫 화면을 다시 그렸다/);
  assert.equal(a.portfolio.length, 8000);
});

test('고를 이야기: AI가 고른 것 먼저, 겹치면 한 번', () => {
  const r: CompanyFit = {
    lines: [],
    pick: { source: 'card', title: 'A', why: '이유' },
    opening: '',
    others: [
      { source: 'portfolio', title: 'B', why: '' },
      { source: 'card', title: 'A', why: '' },
    ],
  };
  assert.deepEqual(
    fitChoices(r).map((c) => c.title),
    ['A', 'B'],
  );
  assert.deepEqual(fitChoices({ ...r, pick: { source: 'none', title: '', why: '' }, others: [] }), []);
});
