import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerStageCheck, FORMAT_STRATEGY, INTERVIEW_FORMATS, pendingStageChecks, planReminders, stageCheck, type Goal } from '../src/index.ts';

const base: Goal = { id: 'g', company: '토스', role: '프론트엔드', postingText: '', extraNotes: '', interviewDate: '', createdAt: '' };
const day = (s: string, h = 12) => new Date(`${s}T${String(h).padStart(2, '0')}:00:00`);
const apply = (g: Goal, ...answers: Parameters<typeof answerStageCheck>[1][]) =>
  answers.reduce<Goal>((acc, a) => {
    const patch = answerStageCheck(acc, a, day('2026-10-19'));
    assert.notEqual(patch, 'delete');
    return { ...acc, ...(patch as Partial<Goal>) };
  }, g);

test('서류 마감이 지났는데 낸 표시가 없으면 묻고, 안 냈으면 지운다', () => {
  const g = { ...base, posting: { source: 'x', url: 'u', deadline: '2026-10-15' } };
  assert.equal(stageCheck(g, day('2026-10-15')), null, '마감 날에는 아직 묻지 않는다');
  assert.equal(stageCheck(g, day('2026-10-16'))?.kind, 'applied');
  assert.equal(answerStageCheck(g, { kind: 'applied', applied: false }), 'delete');
  const applied = apply(g, { kind: 'applied', applied: true });
  assert.equal(applied.application?.status, 'applied');
  assert.equal(stageCheck(applied, day('2026-10-19')), null, '낸 직후에는 결과를 묻지 않는다');
});

test('서류 결과: 일주일 뒤부터 묻고, 아직이면 며칠 쉬고, 붙으면 면접 종류와 날짜(미정 가능)', () => {
  const g: Goal = { ...base, posting: { source: 'x', url: 'u', deadline: '2026-10-10' }, application: { status: 'applied', at: '2026-10-09T10:00:00' } };
  assert.equal(stageCheck(g, day('2026-10-16')), null);
  assert.equal(stageCheck(g, day('2026-10-17'))?.kind, 'docResult');
  const later = apply(g, { kind: 'later', check: 'docResult' });
  assert.equal(stageCheck(later, day('2026-10-21')), null);
  assert.equal(stageCheck(later, day('2026-10-22'))?.kind, 'docResult');
  const tbd = apply(g, { kind: 'docResult', result: 'pass', next: { round: '1차 면접', format: '실무진 면접', date: '' } });
  assert.equal(tbd.interviewTbd, true);
  assert.equal(stageCheck(tbd, day('2026-10-20')), null, '방금 미정이라고 했으면 바로 다시 묻지 않는다');
  assert.equal(stageCheck(tbd, day('2026-10-21'))?.kind, 'interviewDate', '며칠 뒤 날짜를 묻는다');
  const dated = apply(tbd, { kind: 'interviewDate', date: '2026-10-28', time: '14:00' });
  assert.equal(dated.interviewDate, '2026-10-28');
  assert.equal(dated.interviewTbd, false);
  assert.equal(stageCheck(dated, day('2026-10-28')), null, '면접 날까지는 묻지 않는다');
  const failed = apply(g, { kind: 'docResult', result: 'fail' });
  assert.ok(failed.archivedAt, '서류에서 떨어지면 보관한다');
});

test('면접이 여러 번이어도 하나 끝날 때마다 결과를 묻고 다음 면접으로 이어 간다', () => {
  const g: Goal = { ...base, interviewDate: '2026-10-10', interviewRound: '1차 면접', interviewFormat: '실무진 면접' };
  const ask = stageCheck(g, day('2026-10-11'));
  assert.equal(ask?.kind, 'interviewResult');
  assert.match(ask!.title, /실무진 면접/);
  const second = apply(g, { kind: 'interviewResult', result: 'pass', next: { round: '2차 면접', format: '임원 면접', date: '2026-10-24' } });
  assert.equal(second.debriefs?.[0].outcome, 'pass');
  assert.equal(second.debriefs?.[0].format, '실무진 면접');
  assert.equal(second.interviewDate, '2026-10-24');
  assert.equal(second.interviewFormat, '임원 면접');
  assert.equal(stageCheck(second, day('2026-10-20')), null);
  assert.equal(stageCheck(second, day('2026-10-25'))?.format, '임원 면접');
  const done = apply(second, { kind: 'interviewResult', result: 'pass', next: 'final' });
  assert.equal(done.debriefs?.length, 2);
  assert.equal(done.debriefs?.[0].final, true);
  assert.equal(stageCheck(done, day('2026-10-30')), null, '최종 합격이면 더 묻지 않는다');
});

test('복기를 이미 남겼으면 결과만 채우고 새로 만들지 않는다', () => {
  const g: Goal = { ...base, interviewDate: '2026-10-10', debriefs: [{ id: 'd1', date: '2026-10-10', round: '1차 면접', questions: [{ text: 'q', felt: 'meh' }], outcome: 'waiting', note: '' }] };
  assert.equal(stageCheck(g, day('2026-10-12'))?.kind, 'interviewResult');
  const r = apply(g, { kind: 'interviewResult', result: 'fail' });
  assert.equal(r.debriefs?.length, 1);
  assert.equal(r.debriefs?.[0].questions.length, 1);
  assert.equal(r.debriefs?.[0].outcome, 'fail');
});

test('급한 질문부터, 앱 밖 알림도 같은 질문으로 예약', () => {
  const a: Goal = { ...base, id: 'a', application: { status: 'applied', at: '2026-10-01T10:00:00' } };
  const b: Goal = { ...base, id: 'b', company: '카카오', interviewDate: '2026-10-12' };
  assert.deepEqual(pendingStageChecks([a, b], day('2026-10-19')).map((c) => c.goalId), ['b', 'a']);
  const r = planReminders([{ ...base, posting: { source: 'x', url: 'u', deadline: '2026-10-20' } }], {}, day('2026-10-19', 9));
  assert.ok(r.some((x) => x.id.startsWith('stage-applied-') && x.at.startsWith('2026-10-21')), '마감 다음 날 저녁에 냈는지 묻는다');
});

test('면접 종류마다 전략이 있다', () => {
  for (const f of INTERVIEW_FORMATS) assert.ok(FORMAT_STRATEGY[f].tips.length >= 3, f);
});
