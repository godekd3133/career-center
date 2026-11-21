import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debateEvaluatePrompt, debateSetupPrompt, debateTurnPrompt, evaluatePrompt, followUpPrompt, questionsPrompt, researchPrompt, summaryPrompt } from '../src/prompts.ts';
import { rehearsedEvaluateNote } from '../src/publicInterview.ts';

const base = { role: '사무 행정', jobPostingText: '', extraNotes: '', interviewType: 'personality' as const, questionCount: 6 };
const pub = { ...base, company: '한국전력공사' };
const corp = { ...base, company: '카카오' };
const insight = { talentTraits: [], roleExpectations: [], pastQuestions: [], companySummary: '' } as never;
const question = { id: 'q2', text: '규정과 상사 지시가 다르면 어떻게 하시겠어요?', category: 'situation' as const, intent: '판단', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };

test('공공기관이면 조사, 질문, 꼬리질문에 공기업 인성면접 결을 붙이고 아니면 붙이지 않는다', () => {
  assert.match(researchPrompt(pub, '', true), /인재상과 핵심가치를 찾아 둘 다/);
  assert.doesNotMatch(researchPrompt(corp, '', true), /핵심가치를 찾아 둘 다/);
  const q = questionsPrompt(pub, insight, '', 6);
  assert.match(q, /정의 질문으로 묻지 말고/);
  assert.match(q, /상사 지시와 규정이 다르면/);
  assert.doesNotMatch(questionsPrompt(corp, insight, '', 6), /공공기관 2차 인성면접/);
  const f = followUpPrompt({ target: pub, question, transcript: '청렴은 공직자의 기본이라고 생각합니다.' });
  assert.match(f, /그래서 실제로 그런 적 있어요\?/);
  assert.doesNotMatch(followUpPrompt({ target: corp, question, transcript: '네.' }), /\[공공기관 면접\]/);
});

const R = '신뢰를 주는 길이라고 생각했습니다';

test('평가: 앞 답에 똑같이 나온 말과 그 구간 측정값을 넘기고, 매끄럽게 바꾸지 말라고 한다', () => {
  const segments = [
    { text: '그때 저는', startMs: 0, endMs: 2000 },
    { text: '창구에서 일했는데요', startMs: 4500, endMs: 7000 },
    { text: `공공기관 직원으로서 ${R}`, startMs: 7100, endMs: 10100 },
    { text: '그래서 같이 찾아 드렸어요', startMs: 12500, endMs: 15500 },
  ];
  const pauses = [
    { startMs: 2000, durationMs: 2500 },
    { startMs: 10100, durationMs: 2400 },
  ];
  const note = rehearsedEvaluateNote({ transcript: `창구에서 일했는데요 공공기관 직원으로서 ${R}`, segments, pauses, earlier: [{ transcript: `규정을 지켰습니다. ${R}.` }, { transcript: '다른 이야기' }] });
  assert.match(note, new RegExp(`"${R}"가 이번 답과 이 면접의 앞 답 1개\\(1번\\)`));
  assert.match(note, /끊김 0번/);
  assert.match(note, /빨라지고 끊김이 없어졌어요/);
  assert.match(note, /장면 하나/);
  // 앞 답이 없고 빨라진 구간도 없으면 아무것도 붙이지 않는다
  assert.equal(rehearsedEvaluateNote({ transcript: R }), '');
  const metrics = { measured: false } as never;
  const p = evaluatePrompt({ target: corp, insight, question, transcript: `저는 ${R}`, metrics, profileDigest: '', typed: true, earlier: [{ transcript: `그때도 ${R}` }] });
  assert.match(p, /외운 답으로 들릴 수 있는 곳/);
});

test('보고서: 세 답에 되풀이된 말을 번호와 함께 넘긴다', () => {
  const metrics = { durationSec: 30, timeLimitSec: 60, fillerPerMin: 0, longPauses: 0, paceStatus: 'ok' } as never;
  const p = summaryPrompt(pub, insight, [
    { question, transcript: `민원인 말을 끝까지 들었습니다. ${R}.`, metrics },
    { question, transcript: `규정을 먼저 봤습니다. ${R}.`, metrics },
    { question, transcript: `영수증을 맞췄고 그게 ${R}!`, metrics },
  ]);
  assert.match(p, new RegExp(`"${R}": 1, 2, 3번 답에 글자 그대로`));
  assert.match(p, /topFix로 고르세요/);
  const none = summaryPrompt(pub, insight, [{ question, transcript: '하나', metrics }]);
  assert.doesNotMatch(none, /여러 답에 똑같이 나온 말/);
});

test('토론: 참가자 버릇을 고정하고, 공공기관이면 공기업 토론 결의 주제, 말 자르기와 재촉', () => {
  const s = debateSetupPrompt({ company: '한국전력공사', role: '사무', insight });
  assert.match(s, /지원자 A: 남의 말을 자주 자르고/);
  assert.match(s, /지원자 B: 거의 말을 안 하고/);
  assert.match(s, /지원자 C: 배경 설명을 길게/);
  assert.match(s, /공공요금 인상/);
  assert.doesNotMatch(debateSetupPrompt({ company: '카카오', role: '사무', insight }), /공공요금/);
  const setup = { topic: '전기요금 인상', participants: ['A', 'B', 'C'].map((x) => ({ name: `지원자 ${x}`, stance: '찬성', personality: '' })) };
  assert.match(debateTurnPrompt({ setup, history: [], speaker: '지원자 B', round: 0 }), /한 문장, 20자 안팎/);
  assert.match(debateTurnPrompt({ setup, history: [], speaker: '지원자 C', round: 0 }), /결론 없이 길게/);
  assert.match(debateTurnPrompt({ setup, history: [], speaker: '지원자 A', round: 1, cutIn: true }), /말하는 도중에 끼어드는/);
  assert.match(debateTurnPrompt({ setup, history: [], speaker: '지원자 C', round: 2, wrapUp: true }), /결론을 내 달라고/);
  assert.match(debateEvaluatePrompt({ company: '한국전력공사', role: '사무', setup, history: [] }), /이제 결론 내 주세요/);
});
