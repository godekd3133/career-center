import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTailorEdits, findPastAnswers, locateQuote, questionSimilarity, resumeTailorSource, type Experience, type Goal, type TailorEdit } from '../src/index.ts';

const text = '카페에서 2년 동안 일했습니다. 손님이 많은 시간에도 주문을 정확히 받았습니다. 이 경험으로 책임감을 배웠습니다.';
const edit = (patch: Partial<TailorEdit>): TailorEdit => ({ id: 'e1', target: 't1', original: '', after: '', revised: '', why: '', card: '', ...patch });

test('인용은 띄어쓰기와 문장부호가 달라도 찾는다', () => {
  const at = locateQuote(text, '손님이 많은 시간에도  주문을 정확히 받았습니다');
  assert.ok(at);
  assert.equal(text.slice(at.start, at.end), '손님이 많은 시간에도 주문을 정확히 받았습니다.');
  assert.equal(locateQuote(text, '없는 문장입니다'), null);
});

test('바꾸는 고침과 넣는 고침을 고른 것만 넣는다', () => {
  const edits = [
    edit({ id: 'e1', original: '이 경험으로 책임감을 배웠습니다.', revised: '손님 반응을 보고 일하는 방식을 바꾸는 법을 배웠습니다.' }),
    edit({ id: 'e2', after: '카페에서 2년 동안 일했습니다.', revised: '신메뉴가 나오면 손님에게 먼저 설명했습니다.' }),
    edit({ id: 'e3', original: '카페에서 2년 동안 일했습니다.', revised: '안 고를 고침' }),
  ];
  const r = applyTailorEdits(text, edits, ['e1', 'e2']);
  assert.equal(r.text, '카페에서 2년 동안 일했습니다. 신메뉴가 나오면 손님에게 먼저 설명했습니다. 손님이 많은 시간에도 주문을 정확히 받았습니다. 손님 반응을 보고 일하는 방식을 바꾸는 법을 배웠습니다.');
  assert.deepEqual(r.skipped, []);
});

test('원래 문장을 못 찾은 고침은 건너뛰고 알린다', () => {
  const r = applyTailorEdits(text, [edit({ original: '사라진 문장입니다.', revised: '새 문장' })], ['e1']);
  assert.equal(r.text, text);
  assert.deepEqual(r.skipped, ['e1']);
});

test('다른 회사에 쓴 비슷한 문항의 답을 먼저 찾는다', () => {
  assert.ok(questionSimilarity('지원 동기를 적어 주세요', '우리 회사에 지원하게 된 동기') > questionSimilarity('지원 동기를 적어 주세요', '입사 후 포부'));
  const goals = [
    { id: 'a', company: '토끼전자', formRewrite: { updatedAt: '2026-10-01', items: [{ id: 'i1', question: '입사 후 포부', limit: 0, unit: 'withSpaces', text: '포부 답', usedFacts: [], missing: '' }] } },
    { id: 'b', company: '거북상사', formRewrite: { updatedAt: '2026-10-02', items: [{ id: 'i2', question: '지원하게 된 동기를 적어 주세요', limit: 0, unit: 'withSpaces', text: '동기 답', usedFacts: [], missing: '' }] } },
  ] as Pick<Goal, 'id' | 'company' | 'formRewrite' | 'tailored'>[];
  const found = findPastAnswers(goals, '지원 동기');
  assert.equal(found[0].company, '거북상사');
  assert.equal(found.length, 2);
});

test('예전 자소서로 넣은 답도 다른 회사에 쓴 답으로 찾는다', () => {
  const goals = [
    { id: 'a', company: '토끼전자', formRewrite: { updatedAt: '2026-10-01', items: [{ id: 'i1', question: '입사 후 포부', limit: 0, unit: 'withSpaces', text: '포부 답', usedFacts: [], missing: '' }] } },
  ] as Pick<Goal, 'id' | 'company' | 'formRewrite' | 'tailored'>[];
  const letters = [
    { id: 'l1', company: '다람쥐은행', question: '지원 동기를 적어 주세요', text: '예전에 낸 동기 답', importedAt: '2026-09-01' },
    { id: 'l2', company: '다람쥐은행', question: '성격의 장단점', text: '장단점 답', importedAt: '2026-09-01' },
  ];
  const found = findPastAnswers(goals, '지원하게 된 동기', 6, letters);
  assert.equal(found[0].company, '다람쥐은행');
  assert.equal(found[0].letterId, 'l1');
  assert.equal(found[0].goalId, '');
  assert.equal(found.length, 3);
  // 보관한 답을 넘기지 않으면 예전처럼 목표 답만 본다
  assert.equal(findPastAnswers(goals, '지원 동기').length, 1);
});

test('이력서 줄 고치기: 새 줄은 앞 줄이 끝난 다음 줄에, 앞 줄이 없으면 맨 끝 줄에 넣는다', () => {
  const resume = '- 카페 아르바이트 (2023 - 2024): 주문 응대\n- 학생회 축제 부스 운영: 방문객 300명';
  const r = applyTailorEdits(
    resume,
    [
      edit({ id: 'e1', original: '주문 응대', revised: '주문 응대와 신메뉴 설명' }),
      edit({ id: 'e2', after: '카페 아르바이트', revised: '- 손님 반응을 점장에게 매주 전달' }),
      edit({ id: 'e3', revised: '- 엑셀로 재고표 정리' }),
    ],
    ['e1', 'e2', 'e3'],
    { lines: true },
  );
  assert.equal(r.text, '- 카페 아르바이트 (2023 - 2024): 주문 응대와 신메뉴 설명\n- 손님 반응을 점장에게 매주 전달\n- 학생회 축제 부스 운영: 방문객 300명\n- 엑셀로 재고표 정리');
  assert.deepEqual(r.skipped, []);
});

test('공고에 맞춰 고칠 이력서: 표준 이력서가 있으면 그대로, 없으면 경험 카드를 이력서 줄로', () => {
  const card = (over: Partial<Experience>): Experience => ({ id: 'c', title: '카페 아르바이트', org: '동네 카페', period: '2023', situation: '바쁜 가게', action: '신메뉴를 설명했다.', result: '주문이 늘었다.', skills: [], ...over });
  assert.equal(resumeTailorSource({ resumeText: '  - 표준 이력서 줄  ', experiences: [card({})] }), '- 표준 이력서 줄');
  assert.equal(
    resumeTailorSource({ resumeText: '', experiences: [card({}), card({ title: '빈 카드', action: '', result: '' }), card({ title: '학생회', org: '', result: '' })] }),
    '- 카페 아르바이트 (동네 카페, 2023): 신메뉴를 설명했다. 주문이 늘었다.\n- 학생회: 신메뉴를 설명했다.',
  );
  assert.equal(resumeTailorSource({ resumeText: '', experiences: [] }), '');
});
