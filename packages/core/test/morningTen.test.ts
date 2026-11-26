import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInterviewDay, morningClosing, morningGoal, morningHref, morningLine, morningOpening, morningPrep, morningQuestions, planReminders, type AnswerRecord, type Goal, type InterviewQuestion, type InterviewSession, type Quest } from '../src/index.ts';

const now = new Date(2026, 10, 7, 8, 30);
const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '토스', role: '마케팅', postingText: '', extraNotes: '', interviewDate: '2026-11-07', interviewTime: '14:00', createdAt: '2026-10-01', ...patch });
const q = (id: string, text: string, category: InterviewQuestion['category'] = 'experience'): InterviewQuestion => ({ id, text, category, intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });
const answer = (id: string, text: string, patch: Partial<AnswerRecord> = {}, metrics: Partial<AnswerRecord['metrics']> = {}): AnswerRecord =>
  ({
    questionId: id,
    question: q(id, text),
    transcript: `${text}에 대한 제 답입니다`,
    rawTranscript: '',
    segments: [],
    pauses: [],
    durationMs: 80000,
    metrics: { measured: true, wordsMeasured: true, fillers: [], fillerTotal: 0, timeStatus: 'ok', durationSec: 80, timeLimitSec: 90, deliveryScore: 70, ...metrics },
    ...patch,
  }) as unknown as AnswerRecord;
const fb = (score: number) => ({ contentScore: score, fitScore: score, deliveryScore: 70, awkwardExpressions: [] }) as unknown as AnswerRecord['feedback'];
const rehearsal = (answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id: 'eve', createdAt: '2026-11-06T12:00:00.000Z', goalId: 'g1', questions: answers.map((a) => a.question), answers, status: 'completed', rehearsal: { step: 'done' }, ...patch }) as unknown as InterviewSession;

test('isInterviewDay: 오늘이 면접 날이고 시작 시각 전일 때만', () => {
  assert.equal(isInterviewDay(goal(), now), true);
  assert.equal(isInterviewDay(goal({ interviewDate: '2026-11-08' }), now), false);
  assert.equal(isInterviewDay(goal({ interviewTime: '08:00' }), now), false);
  assert.equal(isInterviewDay(goal({ interviewTime: undefined }), now), true);
  assert.equal(isInterviewDay(goal({ archivedAt: '2026-11-01' }), now), false);
  assert.equal(isInterviewDay(goal({ interviewDate: '' }), now), false);
});

test('morningGoal: 오늘 면접 중 이른 시각부터', () => {
  const g = morningGoal([goal({ id: 'late', interviewTime: '16:00' }), goal({ id: 'tomorrow', interviewDate: '2026-11-08' }), goal({ id: 'early', interviewTime: '10:00' })], now);
  assert.equal(g?.id, 'early');
  assert.equal(morningGoal([goal({ interviewDate: '2026-11-08' })], now), null);
  assert.equal(morningHref('g1'), '#/morning/g1');
});

test('morningQuestions: 실제로 나온 질문, 자소서 질문, 어젯밤 아쉬운 질문 순서로 셋', () => {
  const eve = rehearsal([answer('r1', '협업 갈등을 푼 경험은?', { feedback: fb(85) }), answer('r2', '실패한 캠페인 이야기를 해 주세요', { feedback: fb(40) })]);
  const g = goal({
    research: { pastQuestions: [{ question: '토스 앱에서 고치고 싶은 점은?', source: '잡플래닛 면접 후기', year: 2025 }, { question: '추정 질문', source: 'AI 추정' }] } as never,
    docFollowUps: [{ sentence: '', question: '자소서의 전환율 20%는 어떻게 쟀나요?', prepare: '측정 방법' }],
  });
  const qs = morningQuestions(g, [eve], { now });
  assert.deepEqual(
    qs.map((x) => [x.from, x.text]),
    [
      ['past', '토스 앱에서 고치고 싶은 점은?'],
      ['doc', '자소서의 전환율 20%는 어떻게 쟀나요?'],
      ['eve', '실패한 캠페인 이야기를 해 주세요'],
    ],
  );
  assert.equal(qs[0].note, '2025년 잡플래닛 면접 후기에서 나온 질문이에요');
  assert.equal(qs[1].hint, '측정 방법');
  // 어젯밤 같은 질문에 한 답을 함께 넘긴다
  assert.equal(qs[2].last?.questionId, 'r2');
  assert.deepEqual(qs.map((x) => x.id), ['m1', 'm2', 'm3']);
});

test('morningQuestions: 앞 전형에서 받은 질문(아쉬웠던 것 먼저)과 다른 지원자 질문이 먼저, 출처 없는 기출은 빼고', () => {
  const g = goal({
    interviewRound: '2차 면접',
    debriefs: [{ id: 'd', date: '2026-11-01', round: '1차 면접', questions: [{ text: '자기소개 해 주세요', felt: 'good' }, { text: '왜 마케팅인가요?', felt: 'meh' }], outcome: 'pass', note: '' }],
    research: { pastQuestions: [{ question: '출처 없는 질문', source: '' }] } as never,
  });
  const peers = [
    { round: '1차 면접' as const, people: 6, questions: [{ text: '1차 동료 질문', count: 3 }] },
    { round: '2차 면접' as const, people: 5, questions: [{ text: '2차 적게 받은 질문', count: 2 }, { text: '2차 많이 받은 질문', count: 4 }] },
  ];
  const qs = morningQuestions(g, [], { peers, now });
  assert.deepEqual(qs.map((x) => x.text), ['왜 마케팅인가요?', '자기소개 해 주세요', '2차 많이 받은 질문']);
  assert.equal(qs[0].note, '1차 면접에서 받은 질문이에요');
  assert.equal(morningQuestions(g, [], { peers, now: new Date(2026, 10, 1, 8) }).some((x) => x.from === 'past' && x.text === '왜 마케팅인가요?'), false);
});

test('morningQuestions: 자료가 없으면 1분 자기소개와 지원 동기, 같은 질문은 한 번만', () => {
  const qs = morningQuestions(goal({ docFollowUps: [{ sentence: '', question: '우리 회사에 지원하신 이유는 무엇인가요', prepare: '' }] }), [], { now });
  assert.equal(qs.length, 2);
  assert.deepEqual(qs.map((x) => x.from), ['doc', 'basic']);
  assert.ok(qs.every((x) => x.last === null));
});

test('morningLine: 나빠진 것은 말하지 않고 잰 것만 한 줄', () => {
  const last = answer('r', '질문', {}, { durationSec: 110, timeStatus: 'over', fillerTotal: 0, fillers: [] });
  assert.equal(morningLine({ text: '네 저는 고객 데이터를 보고 바꿨습니다', typed: false, durationSec: 70 }, last), '어젯밤보다 40초 짧게, 더 깔끔하게 끝냈어요.');
  const filler = answer('r', '질문', {}, { fillerTotal: 5, fillers: [{ word: '음', count: 5 }] });
  assert.equal(morningLine({ text: '음 저는 고객을 먼저 봤습니다', typed: false, durationSec: 80 }, filler), '말버릇이 어젯밤 5번에서 1번으로 줄었어요.');
  // 더 길어지고 말버릇도 그대로면 나쁘다고 하지 않는다
  assert.equal(morningLine({ text: '음 음 음 음 음 음 길게 말했어요', typed: false, durationSec: 85 }, filler), '어젯밤처럼 차분하게 말했어요. 이 느낌 그대로 가면 돼요.');
  assert.equal(morningLine({ text: '첫 답', typed: false, durationSec: 42 }, null), '42초 동안 소리 내 말해 봤어요. 입이 풀렸어요.');
  assert.match(morningLine({ text: '적은 답', typed: true, durationSec: 0 }, last), /어젯밤 답을 한 번 더 떠올렸어요/);
  assert.match(morningLine({ text: '  ', typed: false, durationSec: 5 }, last), /충분해요/);
});

test('morningPrep: 이번 지원에서 실제로 한 것만 세 줄까지', () => {
  const before = answer('r2', '실패 이야기', {}, { fillerTotal: 7, fillers: [{ word: '음', count: 7 }] });
  const after = answer('r2', '실패 이야기', {}, { fillerTotal: 3, fillers: [{ word: '음', count: 3 }] });
  const eve = rehearsal([answer('r1', '협업'), before, after], { rehearsal: { step: 'done', retryQuestionId: 'r2' } });
  const quests = [{ goalId: 'g1', status: 'done' }, { goalId: 'g1', status: 'done' }, { goalId: 'g1', status: 'accepted' }, { goalId: 'x', status: 'done' }] as Quest[];
  const lines = morningPrep(goal({ tailored: [{}] as never }), [eve], quests, now);
  assert.deepEqual(lines, ['이번 지원에서 과제 2개를 끝냈어요', '어젯밤 다시 답할 때 "음"이 7번에서 3번으로 줄었어요', '토스 질문에 2번 답해 봤어요']);
  assert.deepEqual(morningPrep(goal(), [], [], now), []);
  assert.match(morningOpening(goal(), lines), /^오늘 토스 면접이에요\. 이만큼 준비했어요\. 이번 지원에서 과제 2개를 끝냈어요\./);
  assert.equal(morningOpening(goal(), []), '오늘 토스 면접이에요. 질문 세 개만 소리 내 답해 보고 가요.');
});

test('morningClosing: 핵심 카드의 내 이야기 하나와 고른 역질문', () => {
  const g = goal({ research: { talentTraits: [{ trait: '주도성', description: '', evidence: '', verified: true }], pastQuestions: [] } as never, reverseQuestions: [{ question: '안 고른 질문', why: '', picked: false }, { question: '첫 분기 목표가 궁금해요', why: '', picked: true }] });
  const cards = [{ id: 'c', title: '동아리 홍보 영상', situation: '', action: '', result: '조회수 3배' }] as never;
  const c = morningClosing(g, cards, [], {});
  assert.equal(c.strength, '가장 자신 있는 이야기는 "동아리 홍보 영상"이에요. 토스가 찾는 주도성과 이어 말해 보세요.');
  assert.equal(c.reverse, '첫 분기 목표가 궁금해요');
  assert.match(c.speech, /잘 다녀와요\.$/);
  const bare = morningClosing(goal(), [], [], {});
  assert.equal(bare.reverse, '입사하면 처음 석 달 동안 어떤 일을 맡게 되나요?');
});

test('planReminders: 면접 90분 전 알림은 아침 10분 연습으로 연다', () => {
  const out = planReminders([goal({ interviewTime: '14:00' })], {}, new Date(2026, 10, 6, 9));
  const warm = out.find((r) => r.id === 'warm-g1');
  assert.equal(warm?.url, '/#/morning/g1');
});
