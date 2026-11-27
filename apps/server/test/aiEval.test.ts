import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AnswerFeedback, CompanyInsight, InterviewQuestion } from '@cc/core';
import { cleanFeedback, cleanInsight } from '../src/postprocess.ts';
import { applyQuestionRewrite, fixQuestionTalk, questionIssues } from '../src/questionStyle.ts';

// 실제 AI 점검(docs/audits/ai-eval-2026-11-07.md)에서 나온 응답을 줄여 옮긴 고정 사례

const q = (o: Partial<InterviewQuestion>): InterviewQuestion => ({ id: 'q1', text: '질문', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...o });

test('질문 말투: "근거", "증거", "추정"과 가운뎃점이 든 질문은 다시 쓰게 한다', () => {
  assert.deepEqual(questionIssues('온기제과 캠페인에서 쿠폰 87건이 실제 성과라고 본 근거는 무엇이었어요?'), ['word']);
  assert.deepEqual(questionIssues('기획·운영 중 어디를 맡으셨어요?'), ['word']);
  assert.deepEqual(questionIssues('쿠폰 87건이 성과라고 본 이유는 뭐였어요?'), []);
});

test('질문 말투: 다시 쓴 질문에도 딱딱한 말이 남으면 받지 않고, 가운뎃점은 쉼표로 푼다', async () => {
  const stiff = q({ text: '온기제과 캠페인에서 쿠폰 87건이 실제 성과라고 본 근거는 무엇이었어요?' });
  const dot = q({ id: 'q2', text: '학회에서 기획·운영 중 어디를 맡으셨어요?' });
  const ok = applyQuestionRewrite([stiff], { items: [{ id: 'q1', text: '쿠폰 87건이 성과라고 본 이유는 뭐였어요?' }] }, new Set(['q1']));
  assert.equal(ok[0].text, '쿠폰 87건이 성과라고 본 이유는 뭐였어요?');
  // 다시 쓴 것에도 "근거"가 남으면 원래 질문을 쓰되, 가운뎃점만은 푼다
  const out = applyQuestionRewrite([stiff, dot], { items: [{ id: 'q1', text: '성과라고 본 근거가 뭐였어요?' }] }, new Set(['q1', 'q2']));
  assert.equal(out[0].text, stiff.text);
  assert.equal(out[1].text, '학회에서 기획, 운영 중 어디를 맡으셨어요?');
  // AI에게 다시 쓰게 할 때 고칠 점을 알려 준다
  let prompt = '';
  await fixQuestionTalk([stiff], async (p) => ((prompt = p), { items: [{ id: 'q1', text: '쿠폰 87건이 성과라고 본 이유는 뭐였어요?' }] }), { company: 'CJ제일제당', role: '마케팅' });
  assert.match(prompt, /딱딱한 말/);
});

test('답 평가: 화면에 보이는 설명의 가운뎃점은 쉼표로 풀고, 답에서 옮긴 인용은 그대로 둔다', () => {
  const transcript = '팔로워·쿠폰 수로 말씀드리면 6주 동안 팔로워가 3,400명이 됐습니다.';
  const fb = {
    contentScore: 80,
    deliveryScore: 80,
    fitScore: 80,
    summary: '결과를 팔로워·쿠폰 수로 붙였어요.',
    structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '상황·행동·결과가 있어요.' },
    traitFit: [{ trait: '창의', level: 'strong', comment: '시간대·소재를 바꿨어요.' }],
    awkwardExpressions: [{ original: '팔로워·쿠폰 수로 말씀드리면', suggestion: '팔로워와 쿠폰 수로 보면', reason: '말·글이 섞였어요.' }],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '' },
    strengths: ['숫자·기간을 함께 말했어요.'],
    improvements: ['"챙겼습니다" 대신 한 일·횟수를 말해 보세요.'],
    improvedAnswer: '',
    interviewerNote: { impression: '데이터·실행이 보여요.', liked: '영수증이라는 원시 데이터를 시간대별로 정리하고, 결과를 팔로워·쿠폰 수로 붙인 점.', concern: '' },
    followUpQuestion: '기획·운영 중 어디를 맡으셨어요?',
  } as AnswerFeedback;
  const out = cleanFeedback(fb, transcript);
  const shown = [out.summary, out.structure.comment, out.traitFit[0].comment, out.awkwardExpressions[0].reason, ...out.strengths, ...out.improvements, out.interviewerNote.impression, out.interviewerNote.liked, out.followUpQuestion ?? ''];
  assert.ok(shown.every((s) => !s.includes('·')), shown.join(' | '));
  assert.equal(out.interviewerNote.liked, '영수증이라는 원시 데이터를 시간대별로 정리하고, 결과를 팔로워, 쿠폰 수로 붙인 점.');
  assert.equal(out.awkwardExpressions[0].original, '팔로워·쿠폰 수로 말씀드리면');
});

test('회사 알아보기: 회사 요약과 덧붙임 글의 가운뎃점을 쉼표로 푼다', () => {
  const insight: CompanyInsight = {
    companySummary: '비비고, 햇반 같은 식품 브랜드와 설탕·밀가루 같은 식품 소재를 만들어 파는 회사예요.',
    talentTraits: [],
    roleExpectations: [],
    pastQuestions: [],
    sources: [],
    caveats: '이 회사·직무의 기출 질문은 확인하지 못했어요.',
  };
  const out = cleanInsight(insight);
  assert.equal(out.companySummary, '비비고, 햇반 같은 식품 브랜드와 설탕, 밀가루 같은 식품 소재를 만들어 파는 회사예요.');
  assert.equal(out.caveats, '이 회사, 직무의 기출 질문은 확인하지 못했어요.');
});
