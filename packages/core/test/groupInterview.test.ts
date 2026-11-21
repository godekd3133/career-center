import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGroupSetup, groupCompare, groupCompareLine, groupOrder, groupStats, GROUP_CLOSING, GROUP_QUESTIONS, ME, spokenSec, type GroupLine } from '../src/groupInterview.ts';

const names = ['지원자 A', '지원자 B', '지원자 C', '지원자 D'];

test('질문마다 자리가 돌고, 나는 앞사람 둘 이상을 들은 뒤에 답한다', () => {
  const o0 = groupOrder(0, names);
  assert.deepEqual(o0, ['지원자 A', '지원자 B', '지원자 C', ME, '지원자 D']);
  const o1 = groupOrder(1, names);
  assert.deepEqual(o1, ['지원자 B', '지원자 C', ME, '지원자 D', '지원자 A']);
  const o2 = groupOrder(2, names);
  assert.equal(o2.indexOf(ME), 4);
  for (const o of [o0, o1, o2]) assert.equal(o.length, 5);
});

test('손 드는 질문은 손 든 사람 하나 다음에 내가 고른다. 아무도 안 들면 나만', () => {
  assert.deepEqual(groupOrder(3, names, ['지원자 D', '지원자 B']), ['지원자 B', ME, '지원자 D']);
  assert.deepEqual(groupOrder(3, names, []), [ME]);
});

test('물어서는 안 되는 질문은 버리고 기본 질문으로 채우며, 빠진 답은 말하는 방식대로 채운다', () => {
  const out = cleanGroupSetup({
    questions: [
      { text: '결혼 계획은 있으세요?', intent: '' },
      { text: '교대 근무는 괜찮으세요?', intent: '근무 조건' },
      { text: '교대 근무는  괜찮으세요?', intent: '중복' },
    ],
    members: [
      { name: '지원자 A', intro: '물류센터·2년', answers: ['결혼 답', '네, 전 직장에서도 3교대를 했습니다.'], closing: '' },
      { name: '지원자 B', intro: '', answers: [], closing: '열심히 하겠습니다.' },
    ],
  });
  assert.equal(out.questions.length, GROUP_QUESTIONS + 1);
  assert.equal(out.questions[0].text, '교대 근무는 괜찮으세요?');
  assert.equal(out.questions.at(-1)!.text, GROUP_CLOSING);
  assert.ok(out.questions.at(-1)!.volunteer);
  assert.equal(out.members.length, 4);
  assert.equal(out.members[0].answers[0], '네, 전 직장에서도 3교대를 했습니다.');
  assert.equal(out.members[0].intro, '물류센터, 2년');
  assert.ok(out.members.every((m) => m.answers.length === GROUP_QUESTIONS && m.answers.every(Boolean)));
  assert.equal(out.members[1].closing, '열심히 하겠습니다.');
  assert.equal(out.members[2].style, 'short');
});

test('모두 손 들면 짧게 끝내는 사람은 내린다', () => {
  const out = cleanGroupSetup({ questions: [], members: names.map((name) => ({ name, intro: '', answers: [], closing: '한마디' })) });
  assert.equal(out.members.filter((m) => m.closing).length, 3);
});

test('몇 번 몇 초 말했는지 견준다', () => {
  assert.equal(spokenSec(''), 0);
  assert.equal(spokenSec('가'.repeat(310)), 60);
  const lines: GroupLine[] = [
    { speaker: '면접관', text: '질문', question: 0, sec: 0 },
    { speaker: ME, text: '네', question: 0, sec: 5 },
    { speaker: '지원자 A', text: 'a', question: 0, sec: 30 },
    { speaker: '지원자 B', text: 'b', question: 0, sec: 30 },
    { speaker: '지원자 A', text: 'a', question: 1, sec: 20 },
  ];
  const stats = groupStats(lines, names);
  assert.equal(stats[0].speaker, ME);
  assert.deepEqual(
    stats.find((s) => s.speaker === '지원자 A'),
    { speaker: '지원자 A', turns: 2, sec: 50 },
  );
  const c = groupCompare(stats);
  assert.equal(c.mySec, 5);
  assert.equal(c.avgSec, 20);
  assert.equal(c.amount, 'less');
  assert.match(groupCompareLine(c), /1번, 5초/);
  assert.match(groupCompareLine(c), /짧아서/);
});
