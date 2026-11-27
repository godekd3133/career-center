import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech, clipQuote, sameQuestion, pickRecall, recallFromMaterial, tellingSentence, type AnswerRecord, type Experience, type Goal, type InterviewQuestion, type InterviewSession } from '../src/index.ts';

const q = (id: string, text: string): InterviewQuestion => ({ id, text, category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null });

function answer(id: string, text: string, transcript: string, content = 70): AnswerRecord {
  const metrics = analyzeSpeech({ transcript, rawTranscript: transcript, durationMs: 60_000, timeLimitSec: 90, verbatim: true });
  return {
    questionId: id,
    question: q(id, text),
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: 60_000,
    metrics,
    feedback: { contentScore: content, fitScore: content, deliveryScore: 70, improvements: [], awkwardExpressions: [] } as unknown as AnswerRecord['feedback'],
  };
}

const session = (id: string, createdAt: string, answers: AnswerRecord[], patch: Partial<InterviewSession> = {}): InterviewSession =>
  ({ id, createdAt, provider: 'demo', target: { company: 'CJ제일제당', role: '마케팅' }, questions: answers.map((a) => a.question), answers, status: 'completed', summary: { overallScore: 60 }, ...patch }) as unknown as InterviewSession;

const card = (id: string, title: string, result: string, createdAt = '2026-10-12T12:00:00Z'): Experience => ({ id, title, org: '', period: '', situation: '', action: '', result, skills: [], createdAt });

const intern = card('c-intern', '뷰티 스타트업 SNS 운영 인턴', '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요. 정확한 수치는 다시 확인해야 해요.');
const bakery = card('c-bakery', '로컬 베이커리 인스타그램 캠페인', '6주 만에 팔로워가 1,200명에서 3,400명으로 늘었어요');

const goal = { id: 'g-cj', company: 'CJ제일제당', role: '마케팅', postingText: '', extraNotes: '', interviewDate: '2026-11-09', createdAt: '2026-10-20T00:00:00Z', roadmap: { createdAt: '', gaps: [{ target: 'SNS', meaning: '', kind: 'requirement', tier: 'recommended', sourceQuote: null, coverage: 'covered', cardIds: [intern.id], comment: '' }, { target: '데이터', meaning: '', kind: 'requirement', tier: 'required', sourceQuote: null, coverage: 'covered', cardIds: [bakery.id], comment: '' }] } } as unknown as Goal;

const hedged = answer('q3', '인턴 때 저장 수가 늘었다고 했는데, 무엇을 보고 그렇게 말했나요?', '음 카드뉴스를 올리고 나서 저장 수가 두 배쯤 늘었던 것 같습니다. 어 댓글도 많아지고 반응이 좋았습니다.', 55);
const cj = session('s-cj', '2026-10-31T13:30:00Z', [answer('q1', '자기소개 부탁드립니다.', '안녕하세요 김지원입니다.', 80), hedged], { goalId: goal.id });
const now = new Date('2026-11-07T01:00:00Z');
const data = { sessions: [cj], cards: [intern, bakery], goals: [goal], now };

test('clipQuote: 짧으면 그대로, 길면 절 단위로 자르고 잘린 쪽에 말줄임', () => {
  assert.equal(clipQuote('짧은 말이에요.'), '짧은 말이에요.');
  const long = '처음 두 주는 반응이 비슷해서 댓글에 달린 질문을 하나씩 모아 봤더니, 피부 고민을 묻는 질문이 가장 많아서 그 고민을 다룬 카드뉴스를 따로 만들었습니다.';
  const c = clipQuote(long, 52);
  assert.ok(c.length <= 53);
  assert.ok(c.startsWith('…') || c.endsWith('…'));
  // 원문 일부를 그대로 옮긴다
  assert.ok(long.includes(c.replace(/^…|…$/g, '').replace(/,$/, '')));
});

test('sameQuestion: 꼬리질문이 조금 다르게 물어도 같은 질문으로 본다', () => {
  assert.ok(sameQuestion('인턴 때 저장 수가 2배 늘었다고 했는데, 정확히 얼마였나요?', '인턴 때 저장 수가 늘었다고 했는데, 무엇을 보고 그렇게 말했나요?'));
  assert.ok(!sameQuestion('자기소개 부탁드립니다.', '지원 동기를 말해 주세요.'));
});

test('tellingSentence: 중간에 끼어든 "어"도 뗀다', () => {
  assert.equal(tellingSentence('음 우유를 많이 시켜서 어 버린 적이 많았습니다'), '우유를 많이 시켜서 버린 적이 많았습니다');
});

test('tellingSentence: 앞의 "음"만 떼고, 숫자와 흐린 말끝이 든 문장을 고른다', () => {
  assert.equal(tellingSentence(hedged.transcript), '카드뉴스를 올리고 나서 저장 수가 두 배쯤 늘었던 것 같습니다');
  assert.equal(tellingSentence(''), null);
});

test('오늘: 할 일이 목표면 그 회사 연습에서 다시 볼 답을 그대로 인용한다', () => {
  const r = pickRecall({ screen: 'today', href: '#/goal/g-cj' }, data)!;
  assert.equal(r.kind, 'answer');
  assert.equal(r.quote, '카드뉴스를 올리고 나서 저장 수가 두 배쯤 늘었던 것 같습니다');
  assert.equal(r.source, 'CJ제일제당 모의면접 2번 질문');
  assert.equal(r.href, '#/report/s-cj');
  assert.equal(r.when, cj.createdAt);
  assert.ok(hedged.transcript.includes(r.quote));
});

test('오늘: 기록이 하나도 없으면 null', () => {
  assert.equal(pickRecall({ screen: 'today', href: '#/start' }, { sessions: [], cards: [], goals: [], now }), null);
});

test('목표: 필수 요건을 채운 경험 카드를 먼저 인용한다', () => {
  const r = pickRecall({ screen: 'goal', goalId: 'g-cj' }, data)!;
  assert.equal(r.kind, 'card');
  assert.equal(r.source, "경험 카드 '로컬 베이커리 인스타그램 캠페인'");
  assert.equal(r.quote, '6주 만에 팔로워가 1,200명에서 3,400명으로 늘었어요');
  assert.equal(r.href, '#/me/cards');
});

test('보고서: 다른 날 같은 질문에 한 답, 없으면 같은 경험 카드 이야기를 한 예전 답', () => {
  const later = answer('q2', '인턴 때 저장 수가 늘었다고 했는데, 무엇을 보고 그렇게 말했나요?', '이전 게시물 열 개 평균과 비교했습니다.');
  const s2 = session('s-2', '2026-11-05T13:00:00Z', [later], { goalId: goal.id });
  const r = pickRecall({ screen: 'report', sessionId: 's-2', answer: later }, { ...data, sessions: [s2, cj] })!;
  assert.equal(r.href, '#/report/s-cj');
  assert.match(r.quote, /두 배쯤/);

  const other = answer('q1', '성과를 낸 경험을 말해 주세요.', '뷰티 스타트업 인턴에서 카드뉴스를 맡았습니다.');
  const s3 = session('s-3', '2026-11-06T13:00:00Z', [other], { goalId: goal.id });
  const r2 = pickRecall({ screen: 'report', sessionId: 's-3', answer: other }, { ...data, sessions: [s3, cj] });
  // cj 세션의 답에는 '인턴'이 들어 있다
  assert.equal(r2?.href, '#/report/s-cj');
  // 이 면접보다 먼저 한 기록만
  const r3 = pickRecall({ screen: 'report', sessionId: 's-cj', answer: hedged }, { ...data, sessions: [s3, cj] });
  assert.equal(r3?.kind, 'card');
});

test('성장: 2주 넘은 가장 오래된 점수와 그때 한 말', () => {
  const old = session('s-old', '2026-10-17T13:00:00Z', [answer('daily', '실패했던 경험을 말해 주세요.', '음 우유를 너무 많이 시켜서 일주일에 아홉 팩씩 버렸습니다')], { summary: { overallScore: 54 } as InterviewSession['summary'], kind: 'drill', drill: 'daily' });
  const r = pickRecall({ screen: 'growth' }, { ...data, sessions: [cj, old] })!;
  assert.equal(r.kind, 'score');
  assert.equal(r.figure, '54점');
  assert.equal(r.source, '오늘의 3분 면접');
  assert.equal(r.quote, '우유를 너무 많이 시켜서 일주일에 아홉 팩씩 버렸습니다');
  assert.equal(pickRecall({ screen: 'growth' }, { ...data, sessions: [] }), null);
});

test('아침 10분: 어젯밤 답에서 잰 말버릇을 센 그대로', () => {
  const r = pickRecall({ screen: 'morning', goalId: 'g-cj', lasts: [null, hedged] }, data)!;
  assert.equal(r.kind, 'measure');
  assert.equal(r.verbatim, false);
  assert.match(r.quote, /^"(음|어)" 1번, "(음|어)" 1번$/);
  assert.equal(pickRecall({ screen: 'morning', goalId: 'g-other', lasts: [null] }, data), null);
  // 오늘 질문의 지난 답에 말버릇이 없으면 이 회사 연습에서 말버릇이 나온 답
  const calm = cj.answers[0];
  const t = pickRecall({ screen: 'morning', goalId: 'g-cj', lasts: [calm] }, data)!;
  assert.equal(t.kind, 'measure');
  assert.equal(t.source, 'CJ제일제당 모의면접 2번 질문');
  // 다른 회사면 그 답에서 한 말
  const u = pickRecall({ screen: 'morning', goalId: 'g-other', lasts: [calm] }, data)!;
  assert.equal(u.kind, 'answer');
});

test('찌를 곳 재료: 경험 카드 날짜와 주소를 붙인다', () => {
  const r = recallFromMaterial({ kind: 'card', title: intern.title, line: '카드뉴스 저장 수가 예전 게시물보다 2배쯤 늘었어요' }, [intern]);
  assert.equal(r.when, intern.createdAt);
  assert.equal(r.href, '#/me/cards');
  const r2 = recallFromMaterial({ kind: 'resume', title: '표준 이력서', line: '엑셀 피벗으로 매출 정리' }, [], '2026-10-01T00:00:00Z');
  assert.equal(r2.source, '표준 이력서');
});
