import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBlankStoryAnswer, isProductionRole, storyAnswerOf, storyCard, storyContext, storyDone, storyFallback, storyRemaining, storySessionQuestions, STORY_FALLBACKS, STORY_MAX_TURNS } from '../src/storyDig.ts';

test('생산, 설비, 품질, 기능직은 현장 직무로 보고 온라인 마케팅이나 공정거래는 아니다', () => {
  for (const r of ['대기업 생산직', '설비 보전', '품질관리', 'QC 검사원', '반도체 장비 엔지니어', '전기기능사 현장직', 'CNC 가공', '자동차 조립']) assert.ok(isProductionRole(r), r);
  for (const r of ['온라인 마케팅', '프론트엔드 개발자', '공정거래 담당', '', null]) assert.ok(!isProductionRole(r), String(r));
});

test('남은 질문 수와 끝내기', () => {
  const t = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: '체결기 토크 값을 적었어요' }));
  assert.equal(storyRemaining([]), STORY_MAX_TURNS);
  assert.equal(storyRemaining(t(3)), 1);
  assert.ok(!storyDone(t(3)));
  assert.ok(storyDone(t(STORY_MAX_TURNS)));
});

test('기본 질문은 아직 묻지 않은 것부터', () => {
  assert.equal(storyFallback([{ question: '가장 오래 한 일은?', answer: '협력업체 생산직' }]), STORY_FALLBACKS[0]);
  assert.equal(storyFallback([{ question: STORY_FALLBACKS[0], answer: '체결기' }, { question: STORY_FALLBACKS[1], answer: '센서' }]), STORY_FALLBACKS[2]);
});

test('"몰라요", "생각이 안 나요"는 빈 답으로 본다', () => {
  assert.ok(isBlankStoryAnswer('생각이 안 나요'));
  assert.ok(isBlankStoryAnswer('몰라요'));
  assert.ok(!isBlankStoryAnswer('없어진 부품을 찾느라 라인이 섰어요. 그래서 센서 커넥터를 먼저 갈았어요'));
});

test('맥락에서 1분 답만 다시 꺼낸다. 빈 답은 사실에서 뺀다', () => {
  const ctx = storyContext('협력업체에서 체결기를 맡았던 김태민입니다.', [
    { question: '맡은 기계는요?', answer: '나사 체결기요' },
    { question: '힘들었던 건요?', answer: '몰라요' },
  ]);
  assert.equal(storyAnswerOf(ctx), '협력업체에서 체결기를 맡았던 김태민입니다.');
  assert.match(ctx, /나사 체결기요/);
  assert.doesNotMatch(ctx, /몰라요/);
  assert.equal(storyAnswerOf('다른 맥락'), '');
  assert.equal(storyAnswerOf(undefined), '');
});

test('모의면접은 같은 질문을 세 번, 처음만 보면서', () => {
  const qs = storySessionQuestions('hardship');
  assert.equal(qs.length, 3);
  assert.equal(new Set(qs.map((q) => q.text)).size, 1);
  assert.deepEqual(
    qs.map((q) => q.id),
    ['story1', 'story2', 'story3'],
  );
  assert.match(qs[0].basis!, /보면서/);
  assert.equal(storySessionQuestions('intro')[0].category, 'intro');
});

test('경험 카드: 결과를 안 말했으면 채울 것으로', () => {
  const c = storyCard({ answer: 'x', why: 'y', title: '', org: ' 협력업체 ', situation: '라인이 자주 섰다', action: '센서 커넥터를 먼저 갈았다', result: '' }, 'id1', '2026-10-20T00:00:00Z');
  assert.equal(c.org, '협력업체');
  assert.equal(c.result, '(채울 것)');
  assert.equal(c.title, '센서 커넥터를 먼저 갈았다');
  assert.equal(c.origin, 'discovery');
});
