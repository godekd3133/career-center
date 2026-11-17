import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeedback, cleanSummary, cleanTopFix, isGenericFix, isVagueAdvice, unescapeDeep } from '../src/postprocess.ts';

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

test('고칠 점 인용: 그 답변에 있는 말만 남기고, 다른 답변에 있으면 번호를 고치고, 없으면 인용 없이', () => {
  const ts = ['저는 카페에서 일했습니다. 그래서 열심히 했습니다.', '음 제가 지원한 이유는 음 브랜드가 좋아서요.'];
  const fix = { answerNumber: 1, quote: '"그래서 열심히 했습니다"', problem: '결과가 빠졌어요', rewrite: '재방문 손님이 늘었습니다' };
  assert.deepEqual(cleanTopFix(fix, ts), { ...fix, quote: '그래서 열심히 했습니다', repeats: [], why: '' });
  assert.equal(cleanTopFix({ ...fix, quote: '브랜드가 좋아서요' }, ts)?.answerNumber, 2);
  assert.equal(cleanTopFix({ ...fix, quote: '말하지 않은 문장' }, ts)?.quote, '');
  assert.equal(cleanTopFix({ ...fix, answerNumber: 9, quote: '' }, ts)?.answerNumber, 0);
  const s = cleanSummary({ overallScore: 70, headline: '', nextOne: '', topPriorities: ['자신감 있게 말하세요.', '3번 답변 "열심히 했습니다" 뒤에 결과를 붙이기'], traitCoverage: [], topFix: { ...fix, quote: '없는 말' } } as never, ts.map((transcript) => ({ transcript })));
  assert.equal(s.topFix?.quote, '');
  assert.deepEqual(s.topPriorities, ['3번 답변 "열심히 했습니다" 뒤에 결과를 붙이기']);
});

test('막연한 조언: 실제로 한 말을 짚지 않은 "자신감 있게", "구체적으로"는 뺀다', () => {
  assert.equal(isVagueAdvice('좀 더 자신감 있게 말해 보세요'), true);
  assert.equal(isVagueAdvice('경험을 구체적으로 설명하세요'), true);
  assert.equal(isVagueAdvice('"열심히 했다"를 구체적으로 말하면 "손님이 20% 늘었다"처럼'), false);
  assert.equal(isVagueAdvice('결론을 첫 문장에 말하기'), false);
  const out = cleanFeedback({ ...base, improvements: ['자신감 있게 말하세요', '"그냥 했어요" 대신 한 일을 말하기'] } as never, '');
  assert.deepEqual(out.improvements, ['"그냥 했어요" 대신 한 일을 말하기']);
});

test('회사 요약에서 조사 한계를 말하는 문장은 뺀다', async () => {
  const { cleanCompanySummary } = await import('@cc/core');
  assert.equal(
    cleanCompanySummary('토끼코스메틱은 브랜드 마케팅 직무 채용을 진행하는 회사입니다. 이번 조사에는 회사 공식 소개와 사업 내용을 담은 자료가 없어 구체적인 사업 요약은 포함하지 않았습니다.'),
    // 채용 이야기만 하는 빈 문장도 뺀다
    '',
  );
  assert.equal(cleanCompanySummary('공식 자료를 찾지 못해 추정한 내용입니다.'), '');
  assert.equal(cleanCompanySummary('화장품을 만들고 온라인으로 팔아요. 20대 고객이 많아요.'), '화장품을 만들고 온라인으로 팔아요. 20대 고객이 많아요.');
});

test('고칠 점 되풀이: 실제 답변에 있는 인용만, 맨 위 답변과 같은 번호는 빼고 번호 순으로', () => {
  const ts = ['결제 전환율을 3.2%에서 4.1%로 올렸습니다.', '가입 완료율이 12% 올랐습니다.', '리텐션이 5%p 올랐습니다.'];
  const fix = cleanTopFix(
    {
      answerNumber: 2,
      quote: '가입 완료율이 12% 올랐습니다',
      problem: '1, 2, 3번 답변 모두 숫자는 있는데 왜 그 숫자를 목표로 잡았는지가 없어요',
      rewrite: '(처음 목표)를 잡은 이유는 (그 목표로 잡은 이유)였고, 가입 완료율이 12% 올랐습니다.',
      repeats: [
        { answerNumber: 3, quote: '리텐션이 5%p 올랐습니다' },
        { answerNumber: 3, quote: '결제 전환율을 3.2%에서 4.1%로' },
        { answerNumber: 2, quote: '가입 완료율이 12%' },
        { answerNumber: 1, quote: '말하지 않은 문장' },
      ],
      why: '목표를 누가 정해 줘야 움직이는 사람으로 읽힐 수 있어요',
    },
    ts,
  );
  assert.deepEqual(fix?.repeats, [
    { answerNumber: 1, quote: '결제 전환율을 3.2%에서 4.1%로' },
    { answerNumber: 3, quote: '리텐션이 5%p 올랐습니다' },
  ]);
  assert.equal(fix?.why, '목표를 누가 정해 줘야 움직이는 사람으로 읽힐 수 있어요');
});

test('isGenericFix: 어느 지원자에게나 할 말은 날카롭지 않다', () => {
  assert.equal(isGenericFix('답변을 더 구체적으로 해 보세요'), true);
  assert.equal(isGenericFix('구체적인 사례를 들어 주세요'), true);
  assert.equal(isGenericFix('경험을 더 잘 어필해 보세요'), true);
  assert.equal(isGenericFix('결론부터 말하기'), true);
  assert.equal(isGenericFix(''), true);
  assert.equal(isGenericFix('1, 2, 4번 답변 모두 숫자는 있는데, 왜 그 숫자를 목표로 잡았는지는 한 번도 안 나왔어요'), false);
  assert.equal(isGenericFix('2번과 3번 답변이 "저희가"로만 끝나서 내가 맡은 몫이 안 보여요'), false);
});
