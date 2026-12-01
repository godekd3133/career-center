import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiInterviewMix,
  aiQuestionKind,
  answerCollapsed,
  canAskFollowUp,
  DEFAULT_TIMING,
  fitAiQuestions,
  followUpKind,
  followUpRulesFor,
  followUpTooLong,
  hardLimitMs,
  interviewTiming,
  keepDigging,
  maxFollowUps,
  PROBE_LABEL,
  recommendMock,
  TECH_PROBES,
  wantsThinkTime,
  type Goal,
  type InterviewQuestion,
} from '../src/index.ts';

// ───────── 기술 꼬리질문 깊이 ─────────

test('최대 깊이: 기술 3, 그 밖 2, 압박 면접관 +1', () => {
  assert.equal(maxFollowUps({ technical: true }), 3);
  assert.equal(maxFollowUps({}), 2);
  assert.equal(maxFollowUps({ technical: true, style: 'pressure' }), 4);
  assert.equal(maxFollowUps({ style: 'pressure' }), 3);
  assert.ok(canAskFollowUp('q1-f-f', { technical: true }));
  assert.ok(!canAskFollowUp('q1-f-f-f', { technical: true }));
});

test('꼬리질문 깊이 설정: 짧게는 하나, 깊게는 한 단계 더', () => {
  assert.equal(maxFollowUps({ technical: true, depth: 'short' }), 1);
  assert.equal(maxFollowUps({ technical: true, style: 'pressure', depth: 'short' }), 1);
  assert.equal(maxFollowUps({ depth: 'deep' }), 3);
  assert.equal(maxFollowUps({ technical: true, depth: 'deep' }), 4);
});

test('운전, 전날 30분, AI 면접은 깊이 설정보다 앞선다', () => {
  assert.equal(maxFollowUps({ technical: true, driving: true, depth: 'deep' }), 1);
  assert.equal(maxFollowUps({ technical: true, rehearsal: true }), 0);
  assert.equal(maxFollowUps({ format: 'ai', depth: 'deep' }), 0);
  assert.equal(followUpKind('q1', { format: 'ai' }, '저는 문제를 차근차근 풀었습니다 결과도 좋았어요'), null);
});

test('followUpRulesFor: 질문 종류와 면접 대상에서 규칙을 모은다', () => {
  const r = followUpRulesFor({ interviewerStyle: 'pressure', format: 'one' }, { category: 'technical' }, { depth: 'normal' });
  assert.equal(r.technical, true);
  assert.equal(maxFollowUps(r), 4);
  assert.equal(followUpRulesFor({}, { category: 'experience' }).technical, false);
});

test('첫 꼬리질문은 늘 묻고, 그 아래는 답의 질(continue)로 정한다', () => {
  assert.equal(keepDigging('q1', { probe: 'why', continue: false }), true);
  assert.equal(keepDigging('q1-f', { probe: 'principle', continue: true }), true);
  assert.equal(keepDigging('q1-f', { probe: 'principle', continue: false }), false);
  // 답이 무너지면 쉬운 확인 질문은 묻는다
  assert.equal(keepDigging('q1-f-f', { probe: 'basic', continue: false }), true);
  // 정하지 않는 경로(영어 연습)는 묻는다
  assert.equal(keepDigging('q1-f', { probe: 'learned' }), true);
  assert.equal(keepDigging('q1-f', null), false);
});

test('답이 무너졌는지: 모른다는 짧은 답만', () => {
  assert.ok(answerCollapsed('잘 모르겠습니다'));
  assert.ok(answerCollapsed('그건 기억이 잘 안 나요'));
  assert.ok(answerCollapsed("I don't know"));
  assert.ok(answerCollapsed(''));
  assert.ok(!answerCollapsed('B-tree 구조라서 정렬된 채로 찾아갈 수 있어요'));
  // 길게 설명하다가 한 번 "확실하지 않지만"이라고 한 답은 무너진 게 아니다
  assert.ok(!answerCollapsed('확실하지 않지만 인덱스는 B-tree로 되어 있어서 범위 조회도 빠르고, 대신 쓰기가 많으면 인덱스를 고치는 비용이 들어서 쓰기 성능이 떨어질 수 있다고 알고 있습니다'));
});

test('기술 질문은 짧은 답도 서버로 보내 쉬운 확인 질문을 받는다', () => {
  assert.equal(followUpKind('q1', { technical: true }, '모르겠습니다'), 'probe');
  assert.equal(followUpKind('q1', {}, '모르겠습니다'), 'example');
});

test('꼬리질문 길이: 짚은 말 빼고 60자를 넘으면 길다', () => {
  assert.ok(!followUpTooLong("아까 'Redis로 세션을 캐시했다'고 하셨는데, 왜 Redis였어요?"));
  assert.ok(followUpTooLong('그 구조에서 사용자가 열 배로 늘어나고 동시에 쓰기 요청도 몰리면 어떤 부분이 가장 먼저 버거워지고 그때 어떻게 대응하실 건지 말씀해 주시겠어요?'));
  assert.ok(!followUpTooLong(null));
});

test('보고서에 보일 꼬리질문 종류 이름은 한국어로 모두 있다', () => {
  for (const p of TECH_PROBES) assert.ok(PROBE_LABEL[p] && !/[a-z]/i.test(PROBE_LABEL[p]));
  assert.equal(PROBE_LABEL.why, '왜 그 방법');
  assert.equal(PROBE_LABEL.basic, '기본 확인');
});

// ───────── AI 면접 형식 ─────────

test('시간 규칙: 보통 면접은 5초와 1.5배, AI 면접은 준비 30초와 정확히 끊기', () => {
  assert.equal(interviewTiming('one'), DEFAULT_TIMING);
  assert.equal(interviewTiming(undefined).thinkSec, 5);
  assert.equal(hardLimitMs(interviewTiming('one'), 60), 90_000);
  const ai = interviewTiming('ai');
  assert.equal(ai.thinkSec, 30);
  assert.equal(hardLimitMs(ai, 60), 60_000);
  assert.equal(ai.wrapUpWarning, false);
  assert.equal(ai.retry, false);
  assert.equal(ai.replay, false);
  assert.ok(wantsThinkTime(ai, false), 'AI 면접은 생각할 시간을 꺼도 준비 시간이 있다');
  assert.ok(!wantsThinkTime(DEFAULT_TIMING, false));
});

test('AI 면접 질문 묶음: 자기소개, 상황 판단, 가치관 고르기, 많으면 성격 질문', () => {
  assert.deepEqual(aiInterviewMix(3), { intro: 1, situation: 1, values: 1, personality: 0 });
  assert.deepEqual(aiInterviewMix(5), { intro: 1, situation: 2, values: 2, personality: 0 });
  assert.deepEqual(aiInterviewMix(7), { intro: 1, situation: 2, values: 2, personality: 2 });
  for (const n of [1, 3, 5, 7, 10]) {
    const m = aiInterviewMix(n);
    assert.equal(m.intro + m.situation + m.values + m.personality, n);
  }
});

const q = (patch: Partial<InterviewQuestion>): InterviewQuestion => ({ id: 'q', text: '질문', category: 'culture', intent: '', traitsProbed: [], timeLimitSec: 120, fromPastQuestion: false, basis: null, askedBy: null, ...patch });

test('AI 면접 질문 다듬기: 자기소개를 앞으로, 답 시간 60~90초, 선택지는 두 개일 때만', () => {
  const out = fitAiQuestions([
    q({ id: 'a', category: 'situation', timeLimitSec: 200 }),
    q({ id: 'b', category: 'intro', timeLimitSec: 30 }),
    q({ id: 'c', choices: ['빠르게 내놓기', '완성도 높이기'] }),
    q({ id: 'd', choices: ['하나뿐'] }),
  ]);
  assert.deepEqual(out.map((x) => x.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(out.map((x) => aiQuestionKind(x)), ['intro', 'situation', 'values', 'personality']);
  assert.deepEqual(out.map((x) => x.timeLimitSec), [60, 90, 60, 60]);
  assert.equal(out[3].choices, null);
  for (const x of out) assert.ok(x.timeLimitSec >= 60 && x.timeLimitSec <= 90);
});

test('목표의 면접 종류가 AI 면접이면 AI 면접 형식을 추천한다', () => {
  const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '테스트', role: '마케터', postingText: '1차 PT 면접', extraNotes: '', interviewDate: '', createdAt: '2026-10-01', ...patch });
  const p = recommendMock(goal({ interviewFormat: 'AI 면접' }), [], new Date(2026, 9, 19));
  assert.equal(p.format, 'ai');
  assert.ok(p.count >= 5, '자기소개, 상황 판단, 가치관 고르기가 다 들어가게');
  assert.match(p.reasons.format, /AI 면접/);
  assert.doesNotMatch(p.reasons.format, /·|근거|증거/);
  assert.equal(recommendMock(goal(), [], new Date(2026, 9, 19)).format, 'pt');
});
