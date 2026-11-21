import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NumberTurn } from '@cc/core';
import { cleanNumberNext, cleanNumberWrap, nativeDigits, numberNextPrompt, type NumberDrillArgs } from '../src/numberDrill.ts';

const line = '담당 채널 매출 전년 대비 12% 성장';
const turn = (patch: Partial<NumberTurn> = {}): NumberTurn => ({ angle: 'market', need: '같은 기간 시장 성장률', question: '같은 기간 시장은 얼마나 컸어요?', answer: '잘 모르겠어요', unknown: true, ...patch });
const args = (turns: NumberTurn[] = []): NumberDrillArgs => ({ line, context: '편의점 채널 영업관리, 한빛음료', company: '', role: '영업관리', turns });

test('cleanNumberNext: 말하지 않은 숫자가 든 질문은 기본 질문으로 바꾼다', () => {
  const out = cleanNumberNext({ question: '시장이 5% 컸는데 12%면 많이 한 건가요?', angle: 'market', need: '시장 성장률' }, args());
  assert.equal(out.angle, 'scene', '기본 질문은 아직 묻지 않은 쉬운 각도부터');
  assert.doesNotMatch(out.question ?? '', /5%/);
});

test('cleanNumberNext: 좋은 질문은 그대로, 가운뎃점은 풀고, 이미 받은 숫자는 다시 묻지 않는다', () => {
  const ok = cleanNumberNext({ question: '12% 중에 본인이 직접·만든 건 몇 퍼센트예요?', angle: 'myPart', need: '내가 만든 몫' }, args([turn()]));
  assert.equal(ok.question, '12% 중에 본인이 직접, 만든 건 몇 퍼센트예요?');
  const again = cleanNumberNext({ question: '그 기간 시장 성장률은요?', angle: 'market', need: '같은 기간 시장 성장률' }, args([turn()]));
  assert.notEqual(again.angle, 'market');
});

test('cleanNumberNext: 두 번이 안 됐는데 그만두면 기본 질문, 네 번 뒤에는 더 묻지 않는다', () => {
  const early = cleanNumberNext({ question: null, angle: 'market', need: '' }, args([turn()]));
  assert.ok(early.question);
  const full = cleanNumberNext({ question: '목표는요?', angle: 'target', need: '목표' }, args([turn({ angle: 'scene' }), turn(), turn({ angle: 'myPart' }), turn({ angle: 'source' })]));
  assert.equal(full.question, null);
});

test('cleanNumberWrap: 말한 숫자만 쓰고, 계산해서 만든 숫자는 버린다', () => {
  const said = args([turn({ need: '같은 기간 시장 성장률', answer: '시장은 5% 정도 컸어요', unknown: false }), turn({ angle: 'myPart', need: '내가 만든 몫', answer: '모르겠어요', unknown: true })]);
  assert.equal(cleanNumberWrap({ sentence: '시장 5% 성장 대비 12% 성장', template: '' }, said).sentence, '시장 5% 성장 대비 12% 성장');
  assert.equal(cleanNumberWrap({ sentence: '시장보다 7%p 높은 12% 성장', template: '' }, said).sentence, '');
  const t = cleanNumberWrap({ sentence: '시장 5% 대비 12% 성장', template: '시장 5% 대비 12% 성장, 이 중 직접 만든 몫 {내가 만든 몫}' }, said);
  assert.match(t.template, /\{내가 만든 몫\}/);
  assert.equal(cleanNumberWrap({ sentence: '', template: '12% 성장, {팀 평균} 대비' }, said).template, '', '모른다고 하지 않은 숫자 자리는 비우지 않는다');
});

test('numberNextPrompt: 첫 질문은 장면부터, 장면과 내 몫 뒤에야 숫자를 권한다', () => {
  assert.match(numberNextPrompt(args()), /먼저 물으면 좋은 것: scene/);
  assert.match(numberNextPrompt(args([turn({ angle: 'scene', unknown: false, answer: '냉연 강판이었고 그해 원자재 값이 많이 올랐어요' })])), /먼저 물으면 좋은 것: myPart/);
  assert.match(numberNextPrompt(args([turn({ angle: 'scene', unknown: false }), turn({ angle: 'myPart', unknown: false })])), /먼저 물으면 좋은 것: source/);
});

test('cleanNumberNext: 처음에 AI가 그만두면 장면 질문으로 시작한다', () => {
  const out = cleanNumberNext({ question: null, angle: 'market', need: '' }, args());
  assert.equal(out.angle, 'scene');
  assert.ok(out.question);
});

test('cleanNumberWrap: 확인 못 한 숫자 말하는 법은 말한 숫자로만 쓴다', () => {
  const said = args([turn({ angle: 'baseline', need: '전년 매출', answer: '10억쯤이었던 것 같아요', unknown: false }), turn({ angle: 'market', need: '같은 기간 시장 성장률' })]);
  const ok = cleanNumberWrap({ sentence: '', template: '', sayUnsure: '전년 매출은 "제 기억으로는 약 10억 원대"처럼 범위로 말하고, 시장 성장률은 빼고 말하세요.' }, said);
  assert.match(ok.sayUnsure, /10억 원대/);
  const made = cleanNumberWrap({ sentence: '', template: '', sayUnsure: '시장은 3% 컸다고 말하세요.' }, said);
  assert.equal(made.sayUnsure, '', '말하지 않은 숫자를 예로 들면 쓰지 않는다');
});

test('cleanNumberWrap: "두 개"라고 말했으면 "2개"로 써도 된다', () => {
  assert.equal(nativeDigits('신제품 두 개 입점, 세 곳 추가'), '2개 3곳');
  const said = args([turn({ angle: 'myPart', need: '내 몫', answer: '신제품 두 개 입점시킨 게 컸고 4%쯤 될 거예요', unknown: false })]);
  assert.equal(cleanNumberWrap({ sentence: '매출 12% 성장, 신제품 2개 입점으로 약 4% 기여', template: '' }, said).sentence, '매출 12% 성장, 신제품 2개 입점으로 약 4% 기여');
});

test('cleanNumberWrap: 빈자리 이름이 need와 조금 달라도 남은 것끼리 맞춘다', () => {
  const said = args([turn({ angle: 'scale', need: '반품률 개선율' }), turn({ angle: 'baseline', need: '개선 전 반품률', answer: '작년엔 6% 정도', unknown: false })]);
  const out = cleanNumberWrap({ sentence: '반품률 6%에서 개선', template: '반품률 약 6%에서 {반품률 개선폭}만큼 개선' }, said);
  assert.equal(out.template, '반품률 약 6%에서 {반품률 개선율}만큼 개선');
});
