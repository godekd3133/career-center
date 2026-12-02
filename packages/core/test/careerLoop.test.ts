import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerLoop } from '../src/careerLoop.ts';
import { emptyProfile, type Experience, type InterviewSession } from '../src/types.ts';
import type { Goal } from '../src/journey.ts';

const card = (id: string, title: string, org: string): Experience => ({ id, title, org, period: '', situation: 's', action: 'a', result: 'r', skills: [], createdAt: '2026-12-01T00:00:00Z' });
const goal = (id: string, extra: Partial<Goal> = {}): Goal => ({ id, company: `회사${id}`, role: '마케팅', postingText: '', extraNotes: '', interviewDate: '', createdAt: `2026-11-0${id}T00:00:00Z`, ...extra }) as Goal;
const mock = (goalId: string, transcript: string, score: number, rubric?: { result: number }): InterviewSession =>
  ({
    id: `s-${goalId}-${score}`,
    createdAt: '2026-12-01T10:00:00Z',
    goalId,
    kind: 'goal',
    status: 'completed',
    questions: [],
    target: { company: '', role: '' },
    answers: [
      {
        questionId: 'q1',
        question: { id: 'q1', text: '경험 질문', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null },
        transcript,
        typed: true,
        metrics: { measured: false },
        feedback: { contentScore: score, deliveryScore: score, fitScore: score, contentRubric: rubric ? { answered: 3, myPart: 3, reasoning: 3, order: 3, ...rubric } : undefined, structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '' } },
      },
    ],
  }) as unknown as InterviewSession;

const now = new Date('2026-12-02T00:00:00Z');
const written = { formRewrite: { items: [{ id: 'i', question: 'q', text: '썼어요', missing: '' }] } } as unknown as Partial<Goal>;

test('준비 고리: 아무것도 없으면 서류부터', () => {
  const l = careerLoop(emptyProfile(), [], [], now);
  assert.equal(l.current, 'docs');
  assert.equal(l.rounds, 0);
});

test('준비 고리: 서류를 썼으면 그 회사 모의면접', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const l = careerLoop(p, [goal('1', written)], [], now);
  assert.equal(l.current, 'interview');
  assert.match(l.stages[1]!.action, /회사1 모의면접/);
});

test('준비 고리: 면접에서 카드와 이어진 약한 답이 있으면 돌아보기에서 그 경험부터 채운다', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const s = mock('1', '물류센터 동선을 바꿨어요', 55, { result: 1 });
  const l = careerLoop(p, [goal('1', written)], [s], now);
  assert.equal(l.current, 'review');
  assert.equal(l.stages[2]!.href, `#/me/discover/from/${s.id}`);
  assert.match(l.stages[2]!.status, /동선 개선/);
});

test('준비 고리: 돌아볼 것이 없으면 한 바퀴, 다시 면접으로', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const l = careerLoop(p, [goal('1', written)], [mock('1', '물류센터 동선을 바꿨어요', 90)], now);
  assert.equal(l.rounds, 1);
  assert.equal(l.current, 'interview');
  assert.ok(l.stages[2]!.done);
});

test('준비 고리: 경험을 채우면 그 질문 다시 답하기로, 다시 답하면 한 바퀴', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const s = mock('1', '물류센터 동선을 바꿨어요', 55, { result: 1 });
  const filled = { ...s, loopReview: { filledAt: '2026-12-01T11:00:00Z' } };
  const l1 = careerLoop(p, [goal('1', written)], [filled], now);
  assert.equal(l1.current, 'review');
  assert.equal(l1.stages[2]!.href, `#/report/${s.id}/retry/q1`);
  // 다시 답한 답은 같은 결과 안에 붙는다. 다시 답한 점수가 낮아도 다시 고르지 않는다
  const again = { ...filled, answers: [...filled.answers, { ...filled.answers[0]!, transcript: '동선을 바꿔 하루 40분을 줄였어요' }] };
  const l2 = careerLoop(p, [goal('1', written)], [again], now);
  assert.equal(l2.rounds, 1);
  assert.ok(l2.stages[2]!.done);
});

test('준비 고리: 돌아보기를 넘기면 끝난 것으로 본다', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const s = { ...mock('1', '물류센터 동선을 바꿨어요', 55, { result: 1 }), loopReview: { skippedAt: '2026-12-01T11:00:00Z' } };
  const l = careerLoop(p, [goal('1', written)], [s], now);
  assert.notEqual(l.current, 'review');
  assert.ok(l.stages[2]!.done);
});

test('준비 고리: 결과 화면에서는 그 면접의 돌아보기를 보여 준다', () => {
  const p = { ...emptyProfile(), experiences: [card('c1', '동선 개선', '물류센터')] };
  const old = { ...mock('1', '물류센터 동선을 바꿨어요', 55, { result: 1 }), id: 'old', createdAt: '2026-11-20T10:00:00Z' };
  const recent = mock('1', '물류센터 동선을 바꿨어요', 90);
  assert.ok(careerLoop(p, [goal('1', written)], [old, recent], now).stages[2]!.done);
  const l = careerLoop(p, [goal('1', written)], [old, recent], now, 'old');
  assert.equal(l.stages[2]!.href, '#/me/discover/from/old');
});
