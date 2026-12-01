import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanProbeMap, probeMapPrompt } from '../src/probeMap.ts';

const text = '학생회에서 축제 준비를 주도했습니다. 우리 팀은 부스 방문객을 크게 늘렸습니다.';
const args = { text, cards: [{ title: '학생회 축제', detail: '부스 방문객 300명' }], resume: '', otherLetters: [] };

test('글에 없는 문장, 지어낸 숫자, 질문이 아닌 문장, 화면에 띄우지 않는 말, 숫자로 확인되지 않는 어긋남은 걸러 낸다', () => {
  const r = cleanProbeMap(
    {
      probes: [
        { quote: '학생회에서 축제 준비를 주도했습니다', kind: 'bigWord', mark: '주도', reason: '큰 말이라 바로 확인하고 싶어 해요.', questions: ['축제에서 직접 정한 일은 무엇이었나요?', '다음처럼 고쳐 보세요: 축제 일정을 짰습니다.'] },
        { quote: '없는 문장을 지어냈습니다', kind: 'number', mark: '', reason: '숫자가 흐려요.', questions: ['얼마였나요?'] },
        { quote: '우리 팀은 부스 방문객을 크게 늘렸습니다.', kind: 'number', mark: '크게', reason: '얼마만큼인지 물을 수 있어요.', questions: ['500명이 왔다는데 어떻게 셌나요?'] },
        { quote: '우리 팀은 부스 방문객을 크게 늘렸습니다.', kind: 'we', mark: '없는 말', reason: '추정컨대 팀 일로 보여요.', questions: ['맡은 부분은 어디까지였나요?'] },
        { quote: '우리 팀은 부스 방문객을 크게 늘렸습니다.', kind: 'mismatch', mark: '크게', reason: '경험 카드에는 300명으로 적혀 있어요.', questions: ['카드의 300명과 같은 이야기인가요?'] },
      ],
    },
    args,
  );
  // 어긋남은 같은 것을 센 숫자가 자료와 다를 때만 (이 문장에는 숫자가 없어 틀린 지적이 될 수 있다)
  assert.deepEqual(
    r.probes.map((p) => [p.kind, p.mark, p.questions.length]),
    [['bigWord', '주도', 1]],
  );
  assert.equal(r.probes[0].quote, '학생회에서 축제 준비를 주도했습니다.');
  assert.ok(r.probes.every((p) => p.from === 'ai'));
});

test('프롬프트는 고친 문장을 쓰지 말라고 하고 이미 잡은 곳을 넘긴다', () => {
  const p = probeMapPrompt({ ...args, company: '토스', role: 'PM', postingText: '', requirements: ['SQL'], question: '', rules: [{ quote: '학생회에서 축제 준비를 주도했습니다.', kind: 'bigWord' }] });
  assert.match(p, /고친 문장이나 모범 답을 쓰지 마세요/);
  assert.match(p, /\[bigWord\] 학생회에서/);
});

test('다른 자소서와 숫자가 다른 어긋남은 다른 자소서에서 찾아 남긴다', () => {
  const text = '축제 부스 방문객을 500명까지 늘렸습니다.';
  const r = cleanProbeMap(
    { probes: [{ quote: text, kind: 'mismatch', mark: '500명', reason: '다른 자소서에는 300명으로 적혀 있어요.', questions: ['어느 쪽이 맞나요?'] }] },
    { text, cards: [], resume: '', otherLetters: ['축제 부스 방문객 300명을 맞았습니다.'] },
  );
  assert.deepEqual(
    r.probes.map((p) => [p.kind, p.mark]),
    [['mismatch', '500명']],
  );
});
