import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFollowUp } from '../src/followUp.ts';
import { checkEnglishIntro, englishProbeQuestion } from '../src/english.ts';

const answer = "I have worked in sales for six years. I managed three convenience store chains, and my channel sales grew 12%.";

test('영어 꼬리질문: 인용을 대소문자 상관없이 찾고, 뻔한 질문은 영어로 다시 묻는다', () => {
  const out = cleanFollowUp({ followUpQuestion: 'Can you tell me more?', quote: 'My Channel Sales Grew 12%', probe: 'learned' }, answer, [], 'en');
  assert.equal(out.quote, 'my channel sales grew 12%');
  assert.equal(out.followUpQuestion, 'You mentioned "my channel sales grew 12%". What did you learn from that?');
});

test("영어 꼬리질문: 답에 없는 인용은 빼고, you'd 같은 작은따옴표는 인용으로 보지 않는다", () => {
  const out = cleanFollowUp({ followUpQuestion: 'You said "I doubled revenue". What exactly did you do?', quote: 'I doubled revenue', probe: 'didIt' }, answer, [], 'en');
  assert.equal(out.quote, null);
  assert.equal(out.followUpQuestion, englishProbeQuestion('didIt', null));
  const ok = cleanFollowUp({ followUpQuestion: "What would you'd say you learned there? Don't worry.", quote: null, probe: 'learned' }, answer, [], 'en');
  assert.equal(ok.quote, null);
  assert.match(ok.followUpQuestion!, /learned there/);
});

test('한국어 꼬리질문은 그대로 한국어로 다시 묻는다', () => {
  const out = cleanFollowUp({ followUpQuestion: '좀 더 자세히 말씀해 주세요.', quote: '매출을 늘렸다', probe: 'learned' }, '편의점 채널 매출을 늘렸다고 생각합니다', []);
  assert.match(out.followUpQuestion!, /배우셨어요/);
});

test('영어 자기소개 초안: 바탕 글에 없는 숫자를 집는다', () => {
  const r = checkEnglishIntro({ text: 'I grew sales by 20% across six years.', keywords: [' grew sales ', ''], usedCards: [] }, '영업관리 6년, 매출 12% 성장', 30);
  assert.deepEqual(r.unsure, ['20%']);
  assert.deepEqual(r.keywords, ['grew sales']);
  assert.equal(r.tooLong, false);
});
