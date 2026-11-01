import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeedback, cleanSummary, unescapeDeep } from '../src/postprocess.ts';

const base = {
  contentScore: 80,
  deliveryScore: 80,
  fitScore: 80,
  structure: { hasSituation: true, hasAction: true, hasResult: true, conclusionFirst: true },
  strengths: [],
  improvements: [],
  traitFit: [],
  awkwardExpressions: [] as { original: string; suggestion: string; reason: string }[],
  consistencyIssues: [] as { answerSays: string; documentSays: string; risk: string }[],
  spokenStyle: { sounds: 'natural', note: '' },
  improvedAnswer: '',
  interviewerNote: { impression: '', liked: '', concern: '' },
  followUpQuestion: null,
};

test('어색한 표현: 답변에 없는 말, 고친 게 없는 것, 서류 불일치와 겹치는 것은 뺀다', () => {
  const transcript = '저는 1년 넘게 매일 발주표를 대조했고, 사장님께 이대로 시켜 보시라고 했습니다. 제가 짱 잘했어요.';
  const fb = cleanFeedback(
    {
      ...base,
      awkwardExpressions: [
        { original: '1년 넘게', suggestion: '6개월 동안', reason: '' },
        { original: '없는 문장입니다', suggestion: '고침', reason: '' },
        { original: '이대로 시켜 보시라고', suggestion: '이대로 시켜 보시라고', reason: '' },
        { original: '짱 잘했어요', suggestion: '잘 해냈습니다', reason: '' },
        { original: '짱  잘했어요.', suggestion: '잘 해냈습니다', reason: '' },
      ],
      consistencyIssues: [{ answerSays: '1년 넘게 매일 대조', documentSays: '6개월', risk: '' }],
    } as never,
    transcript,
  );
  assert.deepEqual(fb.awkwardExpressions.map((a) => a.original), ['짱 잘했어요']);
});

test('이스케이프된 따옴표를 지우고, 다음 한 가지가 없으면 첫 우선순위의 첫 문장으로', () => {
  assert.equal(unescapeDeep({ a: ['\\"음\\" 같은 말'] }).a[0], '"음" 같은 말');
  const s = cleanSummary({ overallScore: 70, headline: '', topPriorities: ['결론부터 말하기. 배경은 짧게, 숫자를 넣고, 마지막에 배운 점을 말하세요.'], traitCoverage: [] } as never);
  assert.equal(s.nextOne, '결론부터 말하기.');
});
