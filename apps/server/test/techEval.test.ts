import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStructure } from '@cc/core';
import { cleanStructureQuestionsOut, structureQuestionsPrompt } from '../src/codeAsk.ts';
import { evaluatePrompt, followUpPrompt, needsTechNote, summaryPrompt } from '../src/prompts.ts';

const base = { company: '판교게임즈', role: 'Unity 클라이언트', jobPostingText: '', extraNotes: '', questionCount: 5 };
const question = (category: 'technical' | 'experience') => ({ id: 'q1', text: '유니티도 세대별 GC예요?', category, intent: 'GC 이해', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });
const metrics = { durationSec: 30, timeLimitSec: 90, timeStatus: 'ok', overBySec: 0, charCount: 20, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 80 } as never;
const insight = { talentTraits: [], roleExpectations: [] } as never;

test('일반 기술 면접 평가: 확신 없는 판단은 확인해 볼 것으로, 점수를 깎지 않게', () => {
  const tech = { ...base, interviewType: 'technical' as const };
  const ev = evaluatePrompt({ target: tech, insight, question: question('experience'), transcript: '네 세대별이에요', metrics, profileDigest: '' });
  assert.match(ev, /\[기술 질문 평가\]/);
  assert.match(ev, /확인해 볼 것: \(확인할 내용\)/);
  assert.match(ev, /contentScore를 깎지 마세요/);
  // 인성과 직무 섞인 면접도 기술 질문이면 붙는다
  assert.equal(needsTechNote({ ...base, interviewType: 'mixed' }, question('technical')), true);
  assert.equal(needsTechNote({ ...base, interviewType: 'mixed' }, question('experience')), false);
  // 내 코드 면접과 구조 연습은 자기 문구에 같은 규칙이 있어 두 번 붙이지 않는다
  assert.equal(needsTechNote({ ...tech, codeContext: 'x' }, question('technical')), false);
  assert.equal(needsTechNote({ ...tech, structureContext: 'A -> B' }, question('technical')), false);
});

test('구조 설명 연습: 질문 프롬프트, 적지 않은 화살표 거르기, 꼬리질문과 평가에 구조가 붙는다', () => {
  const edges = parseStructure('BattleManager -> EnemySpawner, UIManager');
  const p = structureQuestionsPrompt({ structure: 'BattleManager -> EnemySpawner, UIManager', role: 'Unity 클라이언트', project: '졸작' });
  assert.match(p, /BattleManager -> EnemySpawner, UIManager/);
  assert.match(p, /why 2~3개/);
  const out = cleanStructureQuestionsOut(
    {
      questions: [
        { kind: 'why', from: 'BattleManager', to: 'UIManager', question: 'UIManager를 직접·바로 부르는 이유는요?', intent: '방향' },
        { kind: 'why', from: 'UIManager', to: 'BattleManager', question: '없는 방향', intent: '' },
      ],
    },
    edges,
  );
  assert.equal(out.questions.length, 1);
  assert.match(out.questions[0].question, /직접, 바로/);
  const target = { ...base, interviewType: 'technical' as const, structureContext: 'BattleManager -> UIManager' };
  assert.match(followUpPrompt({ target, question: question('technical'), transcript: '편해서요' }), /구조 설명 연습/);
  const ev = evaluatePrompt({ target, insight, question: question('technical'), transcript: '편해서요', metrics, profileDigest: '' });
  assert.match(ev, /구조 설명 연습 - 지원자가 적은 구조/);
  assert.doesNotMatch(ev, /\[기술 질문 평가\]/);
});

test('요약에는 확인해 볼 것 줄을 고칠 점으로 넘기지 않는다', () => {
  const answers = [{ question: question('technical'), transcript: '세대별', typed: true, metrics, feedback: { contentScore: 70, deliveryScore: 0, fitScore: 60, improvements: ['확인해 볼 것: Unity GC 방식', '결론부터 말하기'] } }];
  const p = summaryPrompt({ ...base, interviewType: 'technical' }, insight, answers as never);
  assert.doesNotMatch(p, /Unity GC 방식/);
  assert.match(p, /결론부터 말하기/);
});
