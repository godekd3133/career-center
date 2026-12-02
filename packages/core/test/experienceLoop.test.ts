import { test } from 'node:test';
import assert from 'node:assert/strict';
import { experienceLoopFocus, experienceLoopPick, type Experience, type InterviewSession } from '../src/index.ts';

const card = (id: string, title: string, org: string): Experience => ({ id, title, org, period: '', situation: '', action: '', result: '', skills: [] });

type A = InterviewSession['answers'][number];
const answer = (id: string, category: string, transcript: string, score: number, rubric?: Partial<Record<'answered' | 'myPart' | 'result' | 'reasoning' | 'order', number>>, follow = false): A =>
  ({
    questionId: id,
    question: { id, text: `${id} 질문`, category, intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null, ...(follow ? { followUp: { quote: null, probe: null } } : {}) },
    transcript,
    feedback: {
      contentScore: score,
      contentRubric: rubric ? { answered: 3, myPart: 3, result: 3, reasoning: 3, order: 3, ...rubric } : undefined,
      structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '' },
    },
  }) as unknown as A;

const cards = [card('c1', '물류센터 동선 개선', '쿠팡'), card('c2', '동아리 회계 정리', '경영학회')];

test('경험 루프: 카드와 이어진 약한 답을 먼저, 비었던 칸을 고른다', () => {
  const s = {
    answers: [
      answer('q1', 'intro', '안녕하세요 쿠팡 물류센터에서', 40),
      answer('q2', 'experience', '경영학회 회계를 맡아서', 80),
      answer('q3', 'experience', '쿠팡 물류센터 동선을 바꿨어요', 60, { result: 1 }),
      answer('q4', 'experience', '그냥 열심히 했어요', 30, { myPart: 0 }),
    ],
  };
  const p = experienceLoopPick(s, cards);
  assert.ok(p);
  assert.equal(p.card?.id, 'c1', '카드 없는 더 낮은 답보다 카드와 이어진 답이 먼저');
  assert.equal(p.n, 3);
  assert.equal(p.gap, 'result');
  assert.match(experienceLoopFocus(p), /물류센터 동선 개선/);
});

test('경험 루프: 카드가 없으면 새로 만들 답, 자기소개와 꼬리질문은 보지 않는다', () => {
  const s = {
    answers: [answer('q1', 'intro', '자기소개', 20), answer('q2', 'experience', '그냥 열심히', 50, { myPart: 1 }), answer('q2f', 'experience', '꼬리 답', 10, undefined, true)],
  };
  const p = experienceLoopPick(s, cards);
  assert.equal(p?.card, null);
  assert.equal(p?.gap, 'myPart');
  assert.equal(p?.n, 2);
});

test('경험 루프: 약한 답이 없으면 null', () => {
  assert.equal(experienceLoopPick({ answers: [answer('q1', 'experience', '쿠팡 물류센터', 90)] }, cards), null);
});

test('경험 루프: 답에 카드 이름이 없어도 질문이 짚은 서류 구절과 카드 본문으로 찾는다', () => {
  const bakery = { ...card('c3', '로컬 베이커리 인스타그램 캠페인', '경영학회'), action: '영수증 시간대를 보고 주 고객이 근처 직장인이라는 걸 확인했어요.' };
  const a = answer('q1', 'experience', '빵집 계정에서 점심 전에 올렸어요', 50, { result: 1 });
  (a.question as { text: string }).text = '자소서에 영수증 시간대를 보고 올리는 시간을 바꿨다고 했는데, 직접 한 일은요?';
  const p = experienceLoopPick({ answers: [a] }, [...cards, bakery]);
  assert.equal(p?.card?.id, 'c3');
});
