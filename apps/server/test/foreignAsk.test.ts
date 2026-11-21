import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePrompt, followUpPrompt } from '../src/prompts.ts';

const base = { company: '외국인 지원자 질문', role: '기본기 연습', jobPostingText: '', extraNotes: '', interviewType: 'personality' as const, questionCount: 5 };
const question = { id: 'fx-fast-check', text: '입사하시면 해외 거래처 관리랑 선적 서류 쪽도 같이 보셔야 되는데, 괜찮으시겠어요?', category: 'situation' as const, intent: '되물어 확인했는지', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null };
const metrics = { durationSec: 30, timeLimitSec: 60, timeStatus: 'ok', overBySec: 0, charCount: 20, syllablesPerMin: 200, paceStatus: 'slow', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 70 } as never;
const insight = { talentTraits: [], roleExpectations: [] } as never;

test('외국인 연습이면 꼬리질문에 되물음 받아 주기, 평가에 문법보다 뜻과 쉬운 말 살리기가 붙는다', () => {
  const target = { ...base, foreignApplicant: true };
  const fu = followUpPrompt({ target, question, transcript: '선적 서류도 같이 본다는 말씀이 맞나요?' });
  assert.match(fu, /외국인 지원자 질문 연습/);
  assert.match(fu, /네, 맞아요/);
  assert.match(fu, /술을 얼마나 마시는지는 묻지 마세요/);
  const ev = evaluatePrompt({ target, insight, question, transcript: '네 괜찮습니다', metrics, profileDigest: '' });
  assert.match(ev, /문법, 조사, 높임법 실수는 크게 깎지 마세요/);
  assert.match(ev, /되물어 확인했다면 좋게 보세요/);
  assert.match(ev, /시너지/);
  assert.match(ev, /어려운 단어는 한두 개만 남기고/);
});

test('외국인 연습이 아니면 아무것도 붙지 않는다', () => {
  assert.doesNotMatch(followUpPrompt({ target: base, question, transcript: 'x' }), /외국인 지원자 질문 연습\]/);
  assert.doesNotMatch(evaluatePrompt({ target: base, insight, question, transcript: 'x', metrics, profileDigest: '' }), /외국인 지원자 질문 연습\]/);
});
