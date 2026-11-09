import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerDiff, diffWorthShowing } from '../src/index.ts';

test('다시 답한 답변에서 넣은 말과 뺀 말을 낱말로 찾는다', () => {
  const d = answerDiff('저는 팀 프로젝트에서 열심히 했습니다', '저는 팀 프로젝트에서 일정을 맡아 마감을 이틀 앞당겼습니다');
  const added = d.parts.filter((p) => p.kind === 'added').map((p) => p.text.trim()).join(' ');
  const removed = d.parts.filter((p) => p.kind === 'removed').map((p) => p.text.trim()).join(' ');
  assert.match(added, /일정을 맡아 마감을 이틀 앞당겼습니다/);
  assert.match(removed, /열심히 했습니다/);
  assert.equal(d.parts[0].kind, 'same');
  assert.ok(d.added >= 5 && d.removed === 2);
  assert.ok(diffWorthShowing(d));
});

test('빈칸이나 줄바꿈만 다르면 같은 답으로 본다', () => {
  const d = answerDiff('저는  개발자입니다.\n감사합니다', '저는 개발자입니다. 감사합니다');
  assert.equal(d.added + d.removed, 0);
  assert.equal(diffWorthShowing(d), false);
  assert.deepEqual(d.parts.map((p) => p.kind), ['same']);
});
