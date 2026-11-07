import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retroDigest, retroOutcome, retroRealText, retroTimeline, quoteInReal, type Debrief, type Goal, type InterviewSession, type Quest } from '../src/index.ts';

const debrief = (patch: Partial<Debrief>): Debrief => ({ id: 'd1', date: '2026-10-10', round: '1차 면접', questions: [], outcome: 'waiting', note: '', ...patch });
const goal = (patch: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  company: '토끼전자',
  role: '백엔드 개발',
  postingText: '[자격요건]\n- Kotlin 서버 개발 경험',
  extraNotes: '',
  interviewDate: '2026-10-10',
  createdAt: '2026-10-01T03:00:00.000Z',
  ...patch,
});

test('돌아보기는 탈락이나 최종 합격으로 끝났을 때만 연다', () => {
  assert.equal(retroOutcome(goal()), null, '복기가 없으면 아직');
  assert.equal(retroOutcome(goal({ debriefs: [debrief({ outcome: 'waiting' })] })), null, '결과를 기다리는 중');
  assert.equal(retroOutcome(goal({ debriefs: [debrief({ outcome: 'pass' })] })), null, '1차 합격은 끝이 아니다');
  assert.equal(retroOutcome(goal({ debriefs: [debrief({ outcome: 'pass', final: true })] }))?.outcome, 'pass', '최종 합격으로 표시');
  assert.equal(retroOutcome(goal({ debriefs: [debrief({ outcome: 'pass', round: '임원 면접' })] }))?.outcome, 'pass', '임원 면접 합격은 최종');
  assert.equal(retroOutcome(goal({ debriefs: [debrief({ outcome: 'fail' })] }))?.outcome, 'fail');
  // 가장 최근 복기로 판단한다: 1차 합격 뒤 2차 탈락
  const two = goal({ debriefs: [debrief({ id: 'a', outcome: 'pass' }), debrief({ id: 'b', date: '2026-10-15', round: '2차 면접', outcome: 'fail' })] });
  assert.deepEqual([retroOutcome(two)?.outcome, retroOutcome(two)?.debrief.id], ['fail', 'b']);
});

test('타임라인은 앱 기록만 날짜 순으로, 날짜 없는 회사 분석은 공고 저장 뒤에', () => {
  const session = { id: 's1', createdAt: '2026-10-05T01:00:00.000Z', goalId: 'g1', questions: [{ id: 'q1' }, { id: 'q2' }], answers: [{ question: { text: '자기소개' } }], summary: { nextOne: '결론부터 말하기' } } as unknown as InterviewSession;
  const quest = { id: 'q1', goalId: 'g1', title: 'SQLD 따기', status: 'done', doneAt: '2026-10-03T01:00:00.000Z' } as Quest;
  const g = goal({
    research: { companySummary: '', talentTraits: [{ trait: '주도성', description: '', evidence: '', verified: true }], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' },
    debriefs: [debrief({ outcome: 'fail', questions: [{ text: '왜 Kotlin인가요?', felt: 'meh' }] })],
  });
  const t = retroTimeline(g, [session], [quest, { ...quest, id: 'q2', goalId: 'other' }]);
  assert.deepEqual(
    t.map((x) => x.kind),
    ['posting', 'research', 'quest', 'practice', 'round'],
  );
  assert.equal(t[2].date, '2026-10-03');
  assert.match(t[3].detail, /결론부터 말하기/);
  assert.equal(t[4].title, '1차 면접 불합격');
});

test('AI에 넘길 기록에 복기 질문과 아쉬웠던 표시가 들어간다', () => {
  const g = goal({ debriefs: [debrief({ outcome: 'fail', questions: [{ text: '왜 Kotlin인가요?', felt: 'meh' }], note: '면접관이 숫자를 계속 물었다' })] });
  const d = retroDigest(g, [], []);
  assert.match(d, /왜 Kotlin인가요\? \(아쉬웠어요\)/);
  assert.match(d, /메모: 면접관이 숫자를 계속 물었다/);
  assert.ok(d.length <= 20000);
});

test('실제 있었던 말인지: 복기와 대화 답에 있는 구절만 인정', () => {
  const real = retroRealText(goal({ debriefs: [debrief({ questions: [{ text: '왜 Kotlin인가요?', felt: 'meh' }], note: '' })] }), [{ question: '막힌 순간은?', answer: '트래픽 숫자를 물어봐서 말이 막혔어요' }]);
  assert.ok(quoteInReal('트래픽 숫자를 물어봐서', real));
  assert.ok(quoteInReal('왜 Kotlin인가요', real));
  assert.ok(!quoteInReal('면접관이 고개를 저었어요', real), '지어낸 장면');
  assert.ok(!quoteInReal('', real));
});
