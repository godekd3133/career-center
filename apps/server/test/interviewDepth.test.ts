import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followUpTooLong, type CompanyInsight, type InterviewQuestion, type InterviewTarget } from '@cc/core';
import { evaluatePrompt, followUpPrompt, questionsPrompt, summaryPrompt } from '../src/prompts.ts';
import { BASIC_PROBE, cleanFollowUp, probeQuestion } from '../src/followUp.ts';
import { settleCollapse, tooLongRetry } from '../src/techFollowUp.ts';
import { aiEvaluateNote, aiFormatRule } from '../src/aiInterview.ts';
import { docMinimum } from '../src/questionDocs.ts';
import { Target } from '../src/routes/shared.ts';

const target = (patch: Partial<InterviewTarget> = {}): InterviewTarget => ({ company: '토스', role: '백엔드 개발자', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: 5, ...patch });
const question = (patch: Partial<InterviewQuestion> = {}): InterviewQuestion => ({ id: 'q2', text: '캐시를 어떻게 설계하셨어요?', category: 'technical', intent: '캐시 설계 이해', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...patch });
const insight = { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' } as unknown as CompanyInsight;

// ───────── 기술 꼬리질문 ─────────

test('기술 질문 꼬리질문은 왜, 다른 선택지, 원리, 규모, 장애로 묻는다', () => {
  const p = followUpPrompt({ target: target(), question: question(), transcript: 'Redis로 세션을 캐시했어요', chain: { depth: 0, max: 3 } });
  for (const probe of ['why', 'alternative', 'principle', 'scale', 'failure', 'basic']) assert.match(p, new RegExp(`${probe}:|probe=${probe}`));
  assert.doesNotMatch(p, /- didIt: 정말 해 본 일인지/);
  assert.match(p, /원 질문에서 1번째예요\(이 질문에서 많아야 3번\)/);
  assert.match(p, /continue/);
  // 경험 질문은 예전 종류 그대로
  const story = followUpPrompt({ target: target(), question: question({ category: 'experience' }), transcript: '팀을 이끌었어요' });
  assert.match(story, /- didIt: 정말 해 본 일인지/);
  assert.doesNotMatch(story, /- why: 왜 그 방법/);
});

test('두 번째부터는 앞 꼬리질문 종류를 알려 같은 걸 다시 묻지 않게', () => {
  const p = followUpPrompt({ target: target(), question: question({ id: 'q2-f' }), transcript: 'TTL을 짧게 뒀어요', chain: { depth: 1, max: 3 }, prevProbe: 'why' });
  assert.match(p, /원 질문에서 2번째예요/);
  assert.match(p, /"why" 종류였어요/);
  const again = followUpPrompt({ target: target(), question: question({ id: 'q2-f-f' }), transcript: '모르겠어요', chain: { depth: 2, max: 3 }, prevProbe: 'basic' });
  assert.match(again, /이번에도 무너졌으면 followUpQuestion을 null/);
});

test('답이 무너지면 쉬운 확인 질문으로, 쉬운 질문에도 무너지면 멈춘다', () => {
  const deep = { followUpQuestion: '그럼 규모가 열 배면요?', quote: null, probe: 'scale' as const, continue: true };
  const out = settleCollapse(deep, '잘 모르겠습니다');
  assert.equal(out.probe, 'basic');
  assert.equal(out.followUpQuestion, BASIC_PROBE);
  assert.equal(out.continue, true);
  // AI가 이미 쉬운 확인 질문을 골랐으면 그 질문 그대로
  const ai = { followUpQuestion: '그럼 캐시가 무엇인지부터 말씀해 주시겠어요?', quote: null, probe: 'basic' as const, continue: false };
  assert.equal(settleCollapse(ai, '모르겠어요').followUpQuestion, ai.followUpQuestion);
  assert.equal(settleCollapse(deep, '모르겠어요', 'basic').followUpQuestion, null);
  // 탄탄한 답은 그대로
  assert.deepEqual(settleCollapse(deep, 'Redis는 메모리에 두니까 디스크보다 빨라서 골랐어요'), deep);
});

test('꼬리질문 길이 검사: 60자 넘으면 다시 묻고, 그래도 길면 기본 질문으로', () => {
  const long = "아까 'Redis로 세션을 캐시했다'고 하셨는데, 그 구조에서 사용자가 열 배로 늘고 쓰기가 몰리면 어디가 먼저 버거워지고 어떻게 대응하실 건지 말씀해 주시겠어요?";
  assert.ok(tooLongRetry(long));
  assert.equal(tooLongRetry("아까 'Redis'라고 하셨는데, 왜 Redis였어요?"), null);
  const out = cleanFollowUp({ followUpQuestion: long, quote: 'Redis로 세션을 캐시했다', probe: 'scale' }, '저는 Redis로 세션을 캐시했다고 말씀드릴 수 있어요');
  assert.ok(out.followUpQuestion);
  assert.ok(!followUpTooLong(out.followUpQuestion), out.followUpQuestion!);
  assert.equal(out.probe, 'scale');
});

test('기술 꼬리질문 기본 질문도 60자 안쪽', () => {
  for (const p of ['why', 'alternative', 'principle', 'scale', 'failure', 'basic'] as const) {
    const t = probeQuestion(p, 'Redis로 세션을 캐시했다');
    assert.ok(!followUpTooLong(t), t);
    assert.doesNotMatch(t, /·|근거|증거/);
  }
});

// ───────── AI 면접 ─────────

test('서버가 AI 면접 형식을 받는다', () => {
  assert.equal(Target.parse({ company: 'a', role: 'b', format: 'ai' }).format, 'ai');
  assert.equal(docMinimum(5, true, 'ai'), 0, 'AI 면접은 서류 질문을 강제로 넣지 않는다');
});

test('AI 면접 질문 만들기: 묶음 수와 준비, 답 시간을 알려 준다', () => {
  const p = questionsPrompt(target({ format: 'ai', questionCount: 7 }), insight, '', 7);
  assert.match(p, /실제 AI 면접처럼/);
  assert.match(p, /자기소개 1개/);
  assert.match(p, /상황 판단 2개/);
  assert.match(p, /가치관 고르기 2개/);
  assert.match(p, /성격 질문 2개/);
  assert.match(p, /준비 시간 30초/);
  assert.match(p, /choices/);
  assert.doesNotMatch(aiFormatRule(5), /성격 질문/);
  // 특정 회사 상표를 쓰지 않는다
  assert.doesNotMatch(p, /잡다|역량검사/);
});

test('AI 면접 평가: 칸마다 보는 것이 다르고 꼬리질문은 없다', () => {
  assert.match(aiEvaluateNote({ category: 'culture', choices: ['속도', '완성도'] }), /하나를 분명히 골랐는지/);
  assert.match(aiEvaluateNote({ category: 'situation', choices: null }), /무엇을 먼저 할지/);
  const metrics = { durationSec: 60, timeLimitSec: 60, timeStatus: 'ok', overBySec: 0, charCount: 100, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, shortPauses: 0, longestPauseSec: 0, startLatencySec: 0, hedgeCount: 0, deliveryScore: 80, notes: [] } as never;
  const p = evaluatePrompt({ target: target({ format: 'ai' }), insight, question: question({ category: 'culture', choices: ['속도', '완성도'] }), transcript: '저는 속도를 고르겠습니다', metrics, profileDigest: '' });
  assert.match(p, /\[AI 면접\]/);
  assert.match(p, /followUpQuestion은 null/);
  assert.doesNotMatch(evaluatePrompt({ target: target(), insight, question: question(), transcript: '답', metrics, profileDigest: '' }), /\[AI 면접\]/);
  assert.match(summaryPrompt(target({ format: 'ai' }), { ...insight, talentTraits: [] }, []), /이번 면접은 AI 면접이에요/);
});
