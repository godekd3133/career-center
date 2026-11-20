import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanScreenQuestionsOut, screenQuestionsPrompt } from '../src/screenAsk.ts';
import { evaluatePrompt, followUpPrompt } from '../src/prompts.ts';

test('화면 질문 프롬프트: 화면마다 한 줄, 질문 순서', () => {
  const p = screenQuestionsPrompt({ role: '프로덕트 디자이너', company: '', project: '핀테크 신규 서비스', captions: ['홈 화면', ''] });
  assert.match(p, /1번 화면: 홈 화면\n2번 화면: \(적지 않음\)/);
  assert.match(p, /first 1개/);
  assert.match(p, /handoff 1개/);
});

test('없는 화면 설명은 버리고 가운뎃점은 쉼표로', () => {
  const r = cleanScreenQuestionsOut(
    {
      screens: [
        { screen: 1, seen: '상단 카드·하단 탭' },
        { screen: 5, seen: '없는 화면' },
      ],
      questions: [{ screen: 1, element: '홈 카드', kind: 'first', question: '이 화면에서 사용자가 제일 먼저 할 일은 뭐예요?', intent: '목적' }],
    },
    2,
  );
  assert.deepEqual(r.screens, [{ screen: 1, seen: '상단 카드, 하단 탭' }]);
  assert.equal(r.questions.length, 1);
});

test('화면 면접이면 꼬리질문과 평가에 화면 설명과 규칙이 붙는다', () => {
  const target = { company: '독서 앱 화면', role: '프로덕트 디자이너', jobPostingText: '', extraNotes: '', interviewType: 'technical' as const, questionCount: 5, screenContext: '1번 화면: 홈\n  보이는 것: 상단 카드 3개' };
  const question = { id: 'scr1_1', text: '카드를 고른 이유가 있어요?', category: 'technical' as const, intent: '고른 이유', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
  assert.match(followUpPrompt({ target, question, transcript: '한눈에 보이게 하려고요' }), /상단 카드 3개/);
  const metrics = { durationSec: 30, timeLimitSec: 90, timeStatus: 'ok', overBySec: 0, charCount: 20, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 80 } as never;
  const ev = evaluatePrompt({ target, insight: { talentTraits: [], roleExpectations: [] } as never, question, transcript: '레퍼런스가 이렇게 해서요', metrics, profileDigest: '' });
  assert.match(ev, /확인은 못 했습니다/);
  assert.doesNotMatch(followUpPrompt({ target: { ...target, screenContext: undefined }, question, transcript: 'x' }), /포트폴리오 면접/);
});
