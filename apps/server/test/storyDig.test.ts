import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STORY_FALLBACKS } from '@cc/core';
import { cleanStoryDraft, cleanStoryNext, oneFix, storyDraftPrompt, storyNextPrompt } from '../src/storyDig.ts';
import { evaluatePrompt } from '../src/prompts.ts';

const turns = [
  { question: '가장 오래 한 일은 어디서 무슨 일이었어요?', answer: '자동차 부품 협력업체 생산직 1년 반이요' },
  { question: '거기서 맡은 기계나 일은 뭐였어요?', answer: '나사 체결기요. 토크 값을 매일 적었어요' },
];

test('다음 질문 프롬프트에 묻고 답한 것과 만들 답이 들어간다', () => {
  const p = storyNextPrompt({ goal: 'hardship', role: '생산직', turns });
  assert.match(p, /어려운 일을 해결한 경험/);
  assert.match(p, /토크 값을 매일 적었어요/);
  assert.match(storyDraftPrompt({ goal: 'intro', role: '', turns }), /자기소개라/);
});

test('말하지 않은 숫자가 든 질문과 뻔한 질문은 기본 질문으로, 3번 전에 그만두면 이어서 묻는다', () => {
  const a = { goal: 'hardship' as const, role: '', turns };
  assert.equal(cleanStoryNext({ question: '라인이 30분씩 섰나요?' }, a).question, STORY_FALLBACKS[1]);
  assert.equal(cleanStoryNext({ question: '더 자세히 말씀해 주세요.' }, a).question, STORY_FALLBACKS[1]);
  assert.equal(cleanStoryNext({ question: null }, a).question, STORY_FALLBACKS[1]);
  assert.equal(cleanStoryNext({ question: '토크 값이 틀리면 어떻게 했어요?' }, a).question, '토크 값이 틀리면 어떻게 했어요?');
  assert.equal(cleanStoryNext({ question: '또?' }, { ...a, turns: [...turns, ...turns] }).question, null);
  assert.equal(cleanStoryNext({ question: null }, { ...a, turns: [...turns, turns[0]] }).question, null);
});

test('1분 답에서 말하지 않은 숫자가 든 문장은 빼고, 결과를 모르면 채울 것', () => {
  const d = cleanStoryDraft(
    {
      answer: '협력업체에서 1년 반 나사 체결기를 맡았습니다. 토크 값을 매일 적었습니다. 그 덕분에 불량이 30% 줄었습니다.',
      why: '그거 면접에서 말해도 되는 일이에요. 기록을 남긴 건 라인을 내 일처럼 봤다는 뜻이에요.',
      title: '토크 값 기록',
      org: '자동차 부품 협력업체',
      situation: '',
      action: '토크 값을 매일 적음',
      result: '',
    },
    { goal: 'hardship', role: '', turns },
  );
  assert.doesNotMatch(d.answer, /30%/);
  assert.match(d.answer, /토크 값을 매일/);
  assert.equal(d.result, '(채울 것)');
  assert.match(d.why, /말해도 되는 일/);
});

test('1분 답 연습이면 평가에 고칠 점 하나 규칙이 붙고, 후처리도 하나만 남긴다', () => {
  const target = { company: '어려운 일을 해결한 경험', role: '생산직', jobPostingText: '', extraNotes: '', interviewType: 'personality' as const, questionCount: 3, storyContext: '[연습하는 1분 답]\n체결기를 맡았습니다.\n[지원자가 말한 사실]\n- 맡은 기계 → 체결기' };
  const question = { id: 'story1', text: '어려웠던 일을 말해 주세요.', category: 'experience' as const, intent: 'x', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null };
  const metrics = { durationSec: 30, timeLimitSec: 60, timeStatus: 'ok', overBySec: 0, charCount: 20, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 80 } as never;
  const insight = { talentTraits: [], roleExpectations: [] } as never;
  assert.match(evaluatePrompt({ target, insight, question, transcript: '체결기를 맡았습니다', metrics, profileDigest: '' }), /딱 하나만/);
  assert.doesNotMatch(evaluatePrompt({ target: { ...target, storyContext: undefined }, insight, question, transcript: 'x', metrics, profileDigest: '' }), /1분 답 연습/);
  const fb = oneFix({ improvements: ['하나', '둘', '셋'], awkwardExpressions: [{ original: 'a', suggestion: 'b', reason: 'c' }] });
  assert.deepEqual(fb.improvements, ['하나']);
  assert.deepEqual(fb.awkwardExpressions, []);
});
