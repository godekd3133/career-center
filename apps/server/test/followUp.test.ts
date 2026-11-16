import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FollowUp } from '@cc/core';
import { cleanFollowUp, isGenericFollowUp, locateQuote, probeQuestion, sameQuote } from '../src/followUp.ts';
import { evaluatePrompt, followUpPrompt, summaryPrompt } from '../src/prompts.ts';

const answer = '계약직으로 8개월 동안 생산관리팀에 있었습니다. 그때 라인 일정을 조율했고, 예방 점검 일정을 새로 짜는 걸 주도했습니다. 그래서 불량률도 줄었습니다.';

test('FollowUp 스키마: 예전 응답처럼 quote와 probe가 없어도 받는다', () => {
  assert.deepEqual(FollowUp.parse({ followUpQuestion: '질문' }), { followUpQuestion: '질문', quote: null, probe: null });
  assert.equal(FollowUp.safeParse({ followUpQuestion: '질문', quote: 'x', probe: 'nope' }).success, false);
});

test('인용 찾기: 띄어쓰기와 따옴표는 무시하고 답변에 적힌 그대로 돌려준다', () => {
  assert.equal(locateQuote(answer, "'라인일정을 조율했고'"), '라인 일정을 조율했고');
  // 말끝만 다르면 답변의 낱말 끝까지 잡는다
  assert.equal(locateQuote(answer, '라인 일정을 조율했다'), '라인 일정을 조율했고');
  assert.equal(locateQuote(answer, '예방 점검 일정을 새로 짜는 걸 주도했다'), '예방 점검 일정을 새로 짜는 걸 주도했습니다');
  // 답변에 없는 말
  assert.equal(locateQuote(answer, '재고를 30% 줄였다'), null);
  assert.equal(locateQuote(answer, '그'), null);
});

test('꼬리질문: 답변에 있는 인용은 남기고 답변의 말로 맞춘다', () => {
  const out = cleanFollowUp({ followUpQuestion: "아까 '라인 일정을 조율했다'고 하셨는데, 그때 실제로 바꾼 게 뭐였어요?", quote: '라인 일정을 조율했다', probe: 'didIt' }, answer);
  assert.equal(out.quote, '라인 일정을 조율했고');
  assert.equal(out.probe, 'didIt');
  assert.match(out.followUpQuestion!, /실제로 바꾼 게/);
});

test('꼬리질문: 답변에 없는 말을 인용하면 인용 없는 질문으로 바꾼다', () => {
  const out = cleanFollowUp({ followUpQuestion: "아까 '재고를 30% 줄였다'고 하셨는데, 결과는 어땠어요?", quote: '재고를 30% 줄였다', probe: 'result' }, answer);
  assert.equal(out.quote, null);
  assert.equal(out.probe, 'result');
  assert.doesNotMatch(out.followUpQuestion!, /재고/);
  assert.match(out.followUpQuestion!, /결과/);
});

test('꼬리질문: quote 칸이 비면 질문 속 따옴표에서 찾는다', () => {
  const out = cleanFollowUp({ followUpQuestion: "'불량률도 줄었습니다'라고 하셨는데, 얼마나요?", quote: null, probe: null }, answer);
  assert.equal(out.quote, '불량률도 줄었습니다');
  assert.equal(out.probe, 'didIt');
});

test('꼬리질문: 이 면접에서 이미 파고든 말을 또 집으면 묻지 않는다', () => {
  const out = cleanFollowUp({ followUpQuestion: "'라인 일정을 조율했고'라고 하셨는데, 내 몫은요?", quote: '라인 일정을 조율했고', probe: 'myPart' }, answer, ['라인 일정을 조율']);
  assert.equal(out.followUpQuestion, null);
  assert.ok(sameQuote('라인 일정을 조율했고', '라인일정을'));
  assert.ok(!sameQuote('불량률', '라인 일정'));
});

test('꼬리질문: 뻔한 질문은 집은 말로 다시 묻는다', () => {
  assert.ok(isGenericFollowUp('그 부분을 좀 더 자세히 말씀해 주세요.'));
  assert.ok(isGenericFollowUp('다른 경험은 없으신가요?'));
  assert.ok(!isGenericFollowUp('예를 들면 어떤 일이었어요?'));
  const withQuote = cleanFollowUp({ followUpQuestion: "'불량률도 줄었습니다'라고 하셨는데, 더 자세히 말씀해 주세요.", quote: '불량률도 줄었습니다', probe: 'result' }, answer);
  assert.equal(withQuote.followUpQuestion, "아까 '불량률도 줄었습니다'고 하셨는데, 그래서 결과는 어떻게 됐어요?");
  const noQuote = cleanFollowUp({ followUpQuestion: '다른 경험도 말씀해 주시겠어요?', quote: null, probe: null }, '그냥 열심히 하는 편입니다.');
  assert.equal(noQuote.followUpQuestion, probeQuestion('example', null));
  assert.equal(noQuote.probe, 'example');
});

test('꼬리질문: 빈 질문은 그대로 null', () => {
  assert.deepEqual(cleanFollowUp({ followUpQuestion: null, quote: '라인', probe: 'didIt' }, answer), { followUpQuestion: null, quote: null, probe: null });
  assert.deepEqual(cleanFollowUp({ followUpQuestion: '  ', quote: null, probe: null }, answer), { followUpQuestion: null, quote: null, probe: null });
});

test('기본 질문: 받침에 따라 인용 뒤 말을 맞춘다', () => {
  assert.match(probeQuestion('myPart', '책임감'), /'책임감'이라고 하셨는데/);
  assert.match(probeQuestion('myPart', '라인 조율'), /'라인 조율'이라고/);
  assert.match(probeQuestion('result', '조율했다'), /'조율했다'고 하셨는데/);
  assert.match(probeQuestion('redo', '팀장'), /'팀장'이라고/);
  assert.match(probeQuestion('redo', '리더'), /'리더'라고/);
});

const target = { company: '한국정밀', role: '생산관리', jobPostingText: '', extraNotes: '', interviewType: 'mixed' as const, questionCount: 6 };
const question = { id: 'q3', text: '생산 일정이 밀렸을 때 어떻게 대응하셨나요?', category: 'experience' as const, intent: '대응 경험', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };

test('꼬리질문 프롬프트: 이미 파고든 말과 면접관 스타일을 넣는다', () => {
  const deep = followUpPrompt({ target: { ...target, interviewerStyle: 'deep' }, question, transcript: answer, asked: ['라인 일정을 조율'] });
  assert.match(deep, /이미 파고든 말[\s\S]*라인 일정을 조율/);
  assert.match(deep, /꼬리를 무는 면접관/);
  assert.match(followUpPrompt({ target: { ...target, interviewerStyle: 'poker' }, question, transcript: answer }), /무표정한 면접관/);
  assert.match(followUpPrompt({ target: { ...target, interviewerStyle: 'warm' }, question, transcript: answer }), /다정한 면접관/);
  assert.doesNotMatch(followUpPrompt({ target, question, transcript: answer }), /\[이 면접에서 이미 파고든 말/);
});

test('평가 프롬프트: 꼬리질문 답이면 앞 답변과 집은 말을 함께 넘긴다', () => {
  const metrics = { measured: false } as never;
  const insight = { talentTraits: [], roleExpectations: [] } as never;
  const fq = { ...question, id: 'q3-f', text: "'라인 일정을 조율했고'라고 하셨는데, 실제로 바꾼 게 뭐였어요?" };
  const p = evaluatePrompt({ target, insight, question: fq, transcript: '어.. 그게 팀장님이랑 같이', metrics, profileDigest: '', followUpOf: { question: question.text, transcript: answer, quote: '라인 일정을 조율했고', probe: 'didIt' } });
  assert.match(p, /꼬리질문이에요/);
  assert.match(p, /앞 답변: 계약직으로 8개월/);
  assert.match(p, /면접관이 집은 말: "라인 일정을 조율했고"/);
  assert.match(p, /지어내지 마세요/);
  assert.doesNotMatch(evaluatePrompt({ target, insight, question, transcript: answer, metrics, profileDigest: '' }), /앞 답변:/);
});

test('보고서 프롬프트: 꼬리질문 문항은 어느 답에 이어 물었는지 번호를 붙인다', () => {
  const insight = { talentTraits: [], roleExpectations: [] } as never;
  const metrics = { durationSec: 30, timeLimitSec: 60, fillerPerMin: 0, longPauses: 0, paceStatus: 'ok' } as never;
  const p = summaryPrompt(target, insight, [
    { question, transcript: answer, metrics },
    { question: { ...question, id: 'q3-f', text: '실제로 바꾼 게 뭐였어요?' }, transcript: '그게..', metrics },
  ]);
  assert.match(p, /"n":1,"question":"[^"]+","followUpOf":null/);
  assert.match(p, /"n":2,"question":"[^"]+","followUpOf":1/);
});
