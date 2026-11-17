import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recommendMock, type Goal, type InterviewSession } from '../src/index.ts';

const today = new Date(2026, 9, 19);
const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '테스트', role: '백엔드 개발자', postingText: '', extraNotes: '', interviewDate: '', createdAt: '2026-10-01', ...patch });
const session = (style: 'warm' | 'deep' | 'poker', type: 'mixed' | 'technical' = 'mixed') =>
  ({ goalId: 'g1', kind: 'goal', questions: [{ id: 'q1' }, { id: 'q2' }, { id: 'q3' }], answers: [{}], target: { interviewerStyle: style, interviewType: type } }) as unknown as InterviewSession;

test('recommendMock: 처음이면 1:1, 다정한 면접관, 질문 3개', () => {
  const p = recommendMock(goal(), [], today);
  assert.deepEqual([p.format, p.style, p.type, p.count], ['one', 'warm', 'mixed', 3]);
});

test('recommendMock: 공고에 적힌 형식을 따른다', () => {
  assert.equal(recommendMock(goal({ postingText: '전형: 서류 > PT 면접 > 임원면접' }), [], today).format, 'pt');
  assert.equal(recommendMock(goal({ postingText: '1차 토론면접' }), [], today).format, 'debate');
  assert.equal(recommendMock(goal({ extraNotes: '임원 면접 예정' }), [], today).format, 'exec');
  assert.equal(recommendMock(goal({ postingText: '면접 방식: 다대일 면접' }), [], today).format, 'panel');
});

test('recommendMock: 2차, 최종 면접은 한 번 연습한 뒤에 임원면접으로', () => {
  const posting = '전형: 서류 > 1차 면접 > 2차 면접';
  assert.equal(recommendMock(goal({ postingText: posting }), [], today).format, 'one');
  assert.equal(recommendMock(goal({ postingText: posting }), [session('warm')], today).format, 'exec');
  assert.equal(recommendMock(goal({ schedule: [{ id: 'e1', kind: '최종 면접', date: '2026-10-25' }] }), [], today).format, 'exec');
});

test('recommendMock: 연습할수록 면접관이 깐깐해지고, 직무 질문으로 넘어간다', () => {
  const once = recommendMock(goal(), [session('warm')], today);
  assert.deepEqual([once.style, once.type, once.count], ['deep', 'technical', 5]);
  assert.equal(recommendMock(goal(), [session('warm'), session('deep', 'technical')], today).style, 'poker');
});

test('recommendMock: 면접이 3일 안이면 실전처럼', () => {
  const p = recommendMock(goal({ interviewDate: '2026-10-21' }), [], today);
  assert.deepEqual([p.style, p.count], ['poker', 7]);
});
