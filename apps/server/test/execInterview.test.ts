import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompanyInsight, InterviewTarget } from '@cc/core';
import { performanceFact, withPerformance } from '../src/researchFacts.ts';
import { followUpPrompt, questionsPrompt, researchPrompt } from '../src/prompts.ts';

const year = (y: number, revenue: number | null, operatingProfit: number | null) => ({ year: y, revenue, operatingProfit, netIncome: null });

test('performanceFact: 전자공시 숫자로 실적 흐름 한 문장', () => {
  const f = performanceFact({ finance: [year(2024, 1e12, -5e9), year(2025, 1.2e12, 6e10)] })!;
  assert.equal(f.text, '2025년 매출은 1조 2,000억원으로 전년보다 20.0% 늘었고, 영업이익은 600억원(영업이익률 5.0%)으로 흑자로 돌아섰어요');
  assert.equal(f.source, '금융감독원 전자공시');
  assert.equal(performanceFact({ finance: [year(2025, 3e10, null)] })!.text, '2025년 매출은 300억원이었어요');
  assert.equal(performanceFact({ finance: [] }), null);
});

test('withPerformance: AI가 옮긴 공시 실적은 서버 숫자로 바꾼다', () => {
  const ours = performanceFact({ finance: [year(2025, 3e10, 1e9)] });
  const ai = [
    { kind: 'performance' as const, text: '매출 310억원이에요', when: null, source: '금융감독원 전자공시', url: null },
    { kind: 'model' as const, text: '과자를 만들어 팔아요', when: null, source: '홈페이지', url: 'https://a.com' },
  ];
  const out = withPerformance(ai, { text: '', sources: [], performance: ours });
  assert.deepEqual(out.map((f) => f.text), [ours!.text, '과자를 만들어 팔아요']);
  assert.deepEqual(withPerformance(ai, null), ai);
});

const target = (format: InterviewTarget['format']): InterviewTarget => ({ company: '토스', role: 'PM', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: 5, format });
const insight = { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '', businessFacts: [{ kind: 'revenue', text: '결제 수수료가 가장 큰 수익원이에요', when: null, source: '기사', url: 'https://a.com' }] } as CompanyInsight;

test('임원면접 질문은 회사 사실을 번호로 받고, 꼬리질문은 숫자로 몰아붙인다', () => {
  const p = questionsPrompt(target('exec'), insight, '', 5);
  assert.match(p, /실제 임원면접처럼/);
  assert.match(p, /F1\. 결제 수수료가 가장 큰 수익원이에요/);
  assert.doesNotMatch(questionsPrompt(target('one'), insight, '', 5), /\[회사 사실\]/);
  const q = { id: 'q2', text: '3년 뒤 수익원은 뭐라고 보세요?', category: 'situation' as const, intent: '사업을 보는 눈', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: '기사: 결제 수수료가 가장 큰 수익원이에요', askedBy: '대표이사' };
  const f = followUpPrompt({ target: target('exec'), question: q, transcript: '대출 중개가 커질 거예요' });
  assert.match(f, /\[임원면접\]/);
  assert.match(f, /기댄 회사 사실: 기사: 결제 수수료/);
  assert.doesNotMatch(followUpPrompt({ target: target('one'), question: q, transcript: '' }), /\[임원면접\]/);
});

test('회사 조사는 사업 사실과 제품을 출처와 함께 묻는다', () => {
  assert.match(researchPrompt(target('one'), '', true), /businessFacts에는/);
  assert.match(researchPrompt(target('one'), '', true), /products에는 대표 제품군/);
  assert.match(researchPrompt(target('one'), '', false), /source="채용 공고"/);
});
