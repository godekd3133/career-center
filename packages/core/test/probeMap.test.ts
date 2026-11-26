import { test } from 'node:test';
import assert from 'node:assert/strict';
import { letterSentences, mergeProbes, probeLetters, probeMaterial, probeSessionQuestions, probesFixed, ruleProbes, withBaseline, type Goal, type Probe, type ProbeSource } from '../src/index.ts';

const kinds = (text: string, ctx = { requirements: [] as string[], sources: [] as ProbeSource[] }) => ruleProbes(text, ctx).map((p) => [p.kind, p.mark]);

test('문장을 원문 위치와 함께 나눈다', () => {
  const text = '첫 문장입니다. 둘째 문장이에요!\n셋째 줄';
  const s = letterSentences(text);
  assert.deepEqual(
    s.map((x) => x.text),
    ['첫 문장입니다.', '둘째 문장이에요!', '셋째 줄'],
  );
  for (const x of s) assert.equal(text.slice(x.start, x.end), x.text);
});

test('출처 없는 성과 숫자와 흐린 양을 잡는다', () => {
  assert.deepEqual(kinds('신규 가입자를 30% 늘렸습니다.'), [['number', '30%']]);
  // 어떻게 쟀는지 적혀 있으면 찌르지 않는다
  assert.deepEqual(kinds('GA로 측정해 보니 가입 전환율이 30% 올랐습니다.'), []);
  assert.deepEqual(kinds('그 결과 매출을 크게 늘렸습니다.'), [['number', '크게']]);
  // 성과가 아닌 숫자는 두지 않는다
  assert.deepEqual(kinds('2년 동안 카페에서 일했습니다.'), []);
});

test('큰 말과 내 몫이 흐린 "우리"를 잡는다', () => {
  assert.deepEqual(kinds('동아리 축제 준비를 주도했습니다.'), [['bigWord', '주도했']]);
  assert.deepEqual(kinds('우리 팀은 앱을 출시했습니다.'), [['we', '우리 팀']]);
  // 내 몫을 밝혔으면 두지 않는다
  assert.deepEqual(kinds('우리 팀에서 제가 결제 화면을 맡았습니다.'), []);
});

test('공고 자격요건과 이어지는데 얇은 문장을 잡는다', () => {
  const ctx = { requirements: ['SQL로 데이터를 다룰 수 있는 분'], sources: [] };
  assert.deepEqual(kinds('SQL을 다룰 수 있습니다.', ctx), [['thin', 'SQL']]);
  // 숫자와 일이 적힌 문장은 얇지 않다
  assert.deepEqual(kinds('주문 데이터 3만 건을 SQL로 묶어 매주 재고표를 만들어 점장님께 드리는 일을 맡았습니다.', ctx), []);
});

test('경험 카드와 숫자가 다르면 어긋남으로 잡고 숫자 질문은 겹치지 않게 뺀다', () => {
  const sources: ProbeSource[] = [{ kind: 'card', title: '학생회 축제', text: '축제 부스 운영. 방문객 300명이 다녀갔다.' }];
  const p = ruleProbes('축제 부스 방문객을 500명까지 늘렸습니다.', { requirements: [], sources });
  assert.deepEqual(
    p.map((x) => x.kind),
    ['mismatch'],
  );
  assert.match(p[0].reason, /학생회 축제/);
  assert.match(p[0].reason, /300명/);
});

test('AI가 짚은 문장을 고쳐 지우면 찌를 곳에서 빠지고 처음보다 줄어든 수를 센다', () => {
  const before = '우리 팀은 앱을 출시했습니다. 고객 불만을 줄이려고 상담 기록을 모두 읽었습니다.';
  const ai: Probe[] = [{ kind: 'mismatch', quote: '고객 불만을 줄이려고 상담 기록을 모두 읽었습니다', mark: '모두', reason: '이력서와 기간이 달라요.', questions: ['몇 건을 읽으셨어요?'], from: 'ai' }];
  const first = mergeProbes(before, ruleProbes(before, { requirements: [], sources: [] }), ai);
  assert.deepEqual(
    first.map((p) => p.kind),
    ['we', 'mismatch'],
  );
  const state = withBaseline(undefined, first.length, true);
  const after = '우리 팀에서 제가 앱 출시 일정을 맡았습니다. 상담 기록 120건을 읽고 불만을 세 갈래로 나눴습니다.';
  const now = mergeProbes(after, ruleProbes(after, { requirements: [], sources: [] }), ai);
  assert.equal(now.length, 0);
  assert.equal(probesFixed(state, now.length), 2);
  // AI 없이 센 처음 수는 AI가 처음 짚을 때 다시 센다, AI로 센 처음 수는 그대로
  assert.equal(withBaseline({ ai: [], baseline: { count: 1, withAi: false, at: '' } }, 4, true).baseline?.count, 4);
  assert.equal(withBaseline(state, 9, true).baseline?.count, 2);
});

test('같은 문장 같은 종류는 하나로 합치고 AI 질문을 앞에 둔다', () => {
  const text = '동아리 축제 준비를 주도했습니다.';
  const ai: Probe[] = [{ kind: 'bigWord', quote: text, mark: '주도', reason: 'x', questions: ['축제에서 처음 낸 의견은 무엇이었나요?'], from: 'ai' }];
  const m = mergeProbes(text, ruleProbes(text, { requirements: [], sources: [] }), ai);
  assert.equal(m.length, 1);
  assert.equal(m[0].mark, '주도했');
  assert.equal(m[0].questions[0], '축제에서 처음 낸 의견은 무엇이었나요?');
  assert.equal(m[0].questions.length, 2);
});

test('빈곳을 채울 재료를 경험 카드에서 짚는다 (자소서에 이미 쓴 문장은 빼고)', () => {
  const sources: ProbeSource[] = [
    { kind: 'card', title: '카페 아르바이트', text: '신메뉴 설명을 맡았다. 신메뉴 주문이 한 달에 40잔에서 90잔으로 늘었다.' },
    { kind: 'resume', title: '표준 이력서', text: '컴퓨터공학 전공' },
  ];
  const m = probeMaterial({ kind: 'number', quote: '신메뉴 주문을 크게 늘렸습니다.' }, sources, '신메뉴 주문을 크게 늘렸습니다.');
  assert.deepEqual(m, { kind: 'card', title: '카페 아르바이트', line: '신메뉴 주문이 한 달에 40잔에서 90잔으로 늘었다.' });
  assert.equal(probeMaterial({ kind: 'we', quote: '날씨가 좋았습니다.' }, sources), null);
});

test('이 목표의 자소서를 양식 답부터 모으고 같은 글은 한 번만', () => {
  const text = '카페에서 손님 응대를 맡아 주문 실수를 줄였습니다.';
  const goal = {
    id: 'g1',
    formRewrite: { items: [{ id: 'f1', question: '지원 동기', text, limit: 0, unit: 'withSpaces' as const, usedFacts: [], missing: '' }], updatedAt: '' },
    tailored: [{ id: 't1', question: '지원 동기', limit: 0, unit: 'withSpaces' as const, original: '', text, review: { targets: [], edits: [] }, accepted: [], updatedAt: '' }],
  } satisfies Pick<Goal, 'id' | 'formRewrite' | 'tailored'>;
  assert.deepEqual(
    probeLetters(goal).map((l) => [l.key, l.editHref]),
    [['form-f1', '#/goal/g1/form']],
  );
});

test('찌를 곳 질문을 모의면접 질문으로 바꾼다 (겹치는 질문은 한 번)', () => {
  const p: Probe = { kind: 'we', quote: '우리 팀은 앱을 출시했습니다.', mark: '우리 팀', reason: '', questions: ['맡은 부분은요?', '맡은 부분은요?'], from: 'rule' };
  const qs = probeSessionQuestions([p, p]);
  assert.equal(qs.length, 1);
  assert.equal(qs[0].basis, '내 자소서 문장에서 나온 질문이에요');
});

test('다른 것을 센 숫자는 단위가 같아도 어긋남으로 보지 않는다', () => {
  const sources: ProbeSource[] = [{ kind: 'card', title: '경영학회 캠페인', text: '경영학회 캠페인. 팀 4명이 인터뷰 12명을 했다. 팔로워가 1,200명에서 3,400명이 됐다.' }];
  const kindsOf = (s: string) => ruleProbes(s, { requirements: [], sources }).map((x) => x.kind);
  assert.ok(!kindsOf('경영학회 캠페인에서 부원 9명과 인터뷰를 나눠 맡았습니다.').includes('mismatch'));
  assert.ok(!kindsOf('경영학회 캠페인으로 팔로워를 1,200명에서 3,400명으로 늘렸습니다.').includes('mismatch'));
  assert.ok(kindsOf('경영학회 캠페인에서 인터뷰 20명을 직접 했습니다.').includes('mismatch'));
});
