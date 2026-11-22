import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCuts, cleanFeedback } from '../src/postprocess.ts';
import { cutRule, evaluatePrompt } from '../src/prompts.ts';

const transcript =
  '저희 회사는 자동차 부품 계열사로 구매팀이 원자재 파트와 외주 파트로 나뉘어 있었고, 협력사가 이백 곳 정도 됐습니다. 그중 제가 맡은 건 냉연 강판 협력사 단가 협상이었고, 세 곳을 한 곳으로 묶어 단가를 낮췄습니다.';
const question = { id: 'q1', text: '원가를 낮춘 경험을 말해 주세요', category: 'experience' as const, intent: '원가 절감', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
const metrics = (patch: Record<string, unknown> = {}) =>
  ({ durationSec: 170, timeLimitSec: 90, timeStatus: 'over', overBySec: 80, charCount: 100, syllablesPerMin: 300, paceStatus: 'ok', fillers: [], fillerTotal: 0, fillerPerMin: 0, repetitions: [], longPauses: 0, deliveryScore: 70, ...patch }) as never;

test('cleanCuts: 답에 실제로 있는 말만, 길게 넘긴 답일 때만 남긴다', () => {
  const cut = [
    { quote: '구매팀이 원자재 파트와 외주 파트로 나뉘어 있었고', why: '조직 소개는 빼도 돼요' },
    { quote: '답에 없는 말을 지어낸 인용입니다', why: '' },
    { quote: '구매팀이 원자재 파트와', why: '겹치는 곳' },
    { quote: '협력사', why: '너무 짧아요' },
  ];
  const out = cleanCuts(cut, transcript, true);
  assert.deepEqual(out.map((c) => c.quote), ['구매팀이 원자재 파트와 외주 파트로 나뉘어 있었고']);
  assert.deepEqual(cleanCuts(cut, transcript, false), [], '권장 시간 안이면 자를 곳을 보여 주지 않는다');
  assert.deepEqual(cleanCuts(undefined, transcript, true), []);
});

test('cleanCuts: 답 대부분을 덮는 인용은 자를 곳이 아니다', () => {
  assert.deepEqual(cleanCuts([{ quote: transcript, why: '' }], transcript, true), []);
});

test('cleanFeedback: over를 넘기면 확인한 자를 곳만 붙는다', () => {
  const base = { contentScore: 70, deliveryScore: 70, fitScore: 70, summary: '', structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '' }, traitFit: [], awkwardExpressions: [], consistencyIssues: [], spokenStyle: { soundsMemorized: false, comment: '' }, strengths: [], improvements: [], improvedAnswer: '', interviewerNote: { impression: '', liked: '', concern: '' }, followUpQuestion: null };
  const fb = cleanFeedback({ ...base, cut: [{ quote: '“협력사가 이백 곳 정도 됐습니다”', why: '숫자가 질문과 상관없어요' }] }, transcript, { over: true });
  assert.equal(fb.cut?.[0].quote, '협력사가 이백 곳 정도 됐습니다');
  assert.deepEqual(cleanFeedback({ ...base, cut: [{ quote: '협력사가 이백 곳 정도 됐습니다', why: '' }] }, transcript).cut, []);
});

test('evaluatePrompt: 권장 시간을 넘긴 말 답에만 자를 곳을 묻는다', () => {
  const target = { company: '한빛정밀', role: '구매팀장', jobPostingText: '', extraNotes: '', interviewType: 'mixed' as const, questionCount: 5 };
  const insight = { talentTraits: [], roleExpectations: [] } as never;
  const long = evaluatePrompt({ target, insight, question, transcript, metrics: metrics(), profileDigest: '' });
  assert.match(long, /170초로, 권장 90초보다 80초 길었어요/);
  assert.match(long, /한 글자도 바꾸지 말고/);
  assert.match(evaluatePrompt({ target, insight, question, transcript, metrics: metrics({ timeStatus: 'ok', durationSec: 80, overBySec: 0 }), profileDigest: '' }), /cut: 빈 배열/);
  assert.match(cutRule({ typed: true, metrics: metrics(), question }), /빈 배열/, '글로 쓴 답은 시간을 재지 않는다');
});
