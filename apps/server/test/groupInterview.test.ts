import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGroupReview, cleanGroupSetupOut, groupReviewPrompt, groupSetupPrompt } from '../src/groupInterview.ts';

test('준비 프롬프트에 네 사람의 말하는 방식이 다 들어간다', () => {
  const p = groupSetupPrompt({ role: '설비 보전', company: '' });
  for (const n of ['지원자 A', '지원자 B', '지원자 C', '지원자 D']) assert.match(p, new RegExp(n));
  assert.match(p, /짧게 끝낸다/);
  assert.match(p, /숫자를 한두 개/);
  assert.match(p, /설비 보전/);
});

test('준비 결과는 마지막 손 드는 질문을 붙인다', () => {
  const out = cleanGroupSetupOut({ questions: [{ text: '본인 단점 하나만 말씀해 주세요.', intent: '' }], members: [] });
  assert.equal(out.questions.length, 4);
  assert.equal(out.questions[0].text, '본인 단점 하나만 말씀해 주세요.');
  assert.ok(out.questions[3].volunteer);
});

const args = {
  role: '생산직',
  questions: [{ text: '교대 근무 괜찮으세요?' }],
  lines: [
    { speaker: '지원자 B', text: '전 직장에서 하루 300개를 맞췄습니다.', question: 0, sec: 20 },
    { speaker: '나', text: '네 괜찮습니다. 협력업체에서 2교대를 했습니다.', question: 0, sec: 8 },
  ],
  compare: '1번, 8초 말했어요. 다른 지원자는 평균 1번, 20초예요.',
};

test('돌아보기 프롬프트에 내 시간과 다른 지원자 답이 들어간다', () => {
  const p = groupReviewPrompt(args);
  assert.match(p, /나 \(8초\)/);
  assert.match(p, /하루 300개/);
  assert.match(p, /딱 하나/);
});

test('예시에 내가 말하지 않은 숫자가 들면 그 문장은 빼고, 인용은 내 말에 있을 때만', () => {
  const r = cleanGroupReview(
    {
      heard: 'B는 300개라는 숫자가 있었고, 나는 8초로 짧았어요.',
      fix: '"네 괜찮습니다"로 끝나서 한 일이 안 들렸어요.',
      example: '네 괜찮습니다. 협력업체에서 2교대를 했습니다. 하루 500개를 맞췄습니다.',
      bestLine: '협력업체에서 2교대를 했습니다',
    },
    args,
  );
  assert.match(r.heard, /300개/);
  assert.doesNotMatch(r.example, /500개/);
  assert.match(r.example, /2교대/);
  assert.equal(r.bestLine, '협력업체에서 2교대를 했습니다');
  assert.equal(cleanGroupReview({ ...r, bestLine: '열정이 넘칩니다' }, args).bestLine, '');
});
