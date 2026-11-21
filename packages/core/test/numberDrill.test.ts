import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addNumberChecks, angleOrder, applyLine, asksNumber, cardHasFigure, completedLine, drillDone, emptyProfile, figureLines, fillNumberCheck, fillTemplate, hasResultNumber, isBigClaim, isUnknownAnswer, nextAngle, openNumberChecks, templateNeeds, type NumberTurn, type Profile } from '../src/index.ts';

const card = (patch: Partial<Profile['experiences'][number]> = {}) => ({ id: 'c1', title: '편의점 채널 영업관리', org: '한빛음료', period: '2021.03 ~ 2026.09', situation: '편의점 3사 담당', action: '신규 입점 SKU 30개 확대', result: '담당 채널 매출 전년 대비 12% 성장. 반품률 개선', skills: [], ...patch });
const profile = (patch: Partial<Profile> = {}): Profile => ({ ...emptyProfile(), ...patch });
const turn = (patch: Partial<NumberTurn> = {}): NumberTurn => ({ angle: 'market', need: '같은 기간 시장 성장률', question: '시장은 얼마나 컸어요?', answer: '잘 모르겠어요', unknown: true, ...patch });

test('hasResultNumber: 날짜와 기간은 성과 숫자로 보지 않는다', () => {
  assert.equal(hasResultNumber('담당 채널 매출 전년 대비 12% 성장'), true);
  assert.equal(hasResultNumber('신규 입점 SKU 30개'), true);
  assert.equal(hasResultNumber('매출 두 배로 늘림'), true);
  assert.equal(hasResultNumber('2023.03 ~ 2024.02 편의점 담당'), false);
  assert.equal(hasResultNumber('2024년 3월부터 6개월간 반품률 개선'), false);
  assert.equal(isBigClaim('반품률 개선'), true);
  assert.equal(isBigClaim('반품률 3%p 개선'), false, '숫자가 있으면 크게 말한 줄이 아니다');
  assert.equal(isBigClaim('거래처 관리 담당'), false);
});

test('figureLines: 숫자 있는 줄을 먼저, 크게 말한 줄을 뒤에, 같은 말은 한 번만', () => {
  const lines = figureLines(profile({ experiences: [card()], resumeText: '- 담당 채널 매출 전년 대비 12% 성장\n- 신규 거래처 개척\n- 주간 회의 참석' }));
  assert.deepEqual(
    lines.map((l) => l.text),
    ['담당 채널 매출 전년 대비 12% 성장.', '신규 입점 SKU 30개 확대', '반품률 개선', '신규 거래처 개척'],
  );
  assert.equal(lines[0].source.kind, 'card');
  assert.equal(lines[0].hasNumber, true);
  assert.equal(lines.at(-1)!.source.kind, 'resume');
  assert.equal(lines.at(-1)!.hasNumber, false);
});

test('cardHasFigure: 날짜만 있는 카드는 숫자가 없다', () => {
  assert.equal(cardHasFigure(card()), true);
  assert.equal(cardHasFigure(card({ action: '거래처 관리', result: '반품률 개선' })), false);
});

test('nextAngle: 쉬운 장면과 내 몫부터, 시장 대비 같은 숫자는 뒤에', () => {
  assert.equal(nextAngle(true, []), 'scene');
  assert.equal(nextAngle(true, [{ angle: 'scene' }]), 'myPart');
  assert.equal(nextAngle(false, []), 'scene');
  const order = angleOrder(true);
  assert.ok(order.indexOf('market') > order.indexOf('myPart'), '시장 대비는 내 몫 뒤에');
  assert.ok(order.indexOf('market') >= 3, '시장 대비는 세 번째 뒤에');
  assert.equal(asksNumber('scene'), false);
  assert.equal(asksNumber('market'), true);
});

test('isUnknownAnswer: 모른다는 말만 있으면 모름, 숫자를 말했으면 답한 것', () => {
  assert.equal(isUnknownAnswer('잘 모르겠어요'), true);
  assert.equal(isUnknownAnswer('기억이 안 나요. 회사에서 확인해 봐야 해요'), true);
  assert.equal(isUnknownAnswer(''), true);
  assert.equal(isUnknownAnswer('정확히는 모르지만 8% 정도였어요'), false);
  assert.equal(isUnknownAnswer('제가 직접 점주님들을 설득해서 늘렸어요'), false);
});

test('drillDone: 네 번까지, 두 번 내리 모르면 멈춘다', () => {
  assert.equal(drillDone([turn()]), false);
  assert.equal(drillDone([turn(), turn({ angle: 'myPart' })]), true);
  assert.equal(drillDone([turn({ unknown: false }), turn({ angle: 'myPart' })]), false);
  assert.equal(drillDone([turn({ unknown: false }), turn({ angle: 'myPart' }), turn({ angle: 'source' })]), true, '장면은 답하고 숫자 두 개를 모르면 멈춘다');
  const known = (angle: NumberTurn['angle']) => turn({ angle, unknown: false });
  assert.equal(drillDone([known('scene'), known('myPart'), known('source')]), false);
  assert.equal(drillDone([known('scene'), known('myPart'), known('source'), known('market')]), true);
});

test('확인할 숫자: 모른 것만 더하고, 같은 줄의 같은 숫자는 한 번만, 나중에 숫자만 채운다', () => {
  let n = 0;
  const makeId = () => `n${++n}`;
  const line = '담당 채널 매출 전년 대비 12% 성장';
  const turns = [turn(), turn({ angle: 'myPart', need: '내가 만든 몫', answer: '신제품 입점이 컸어요', unknown: false }), turn({ angle: 'scene', need: '그때 품목과 상황' })];
  let list = addNumberChecks([], { line, turns, template: '시장 성장률 {같은 기간 시장 성장률}보다 높은 12% 성장', now: '2026-10-20', makeId });
  assert.equal(list.length, 1, '장면 질문은 확인할 숫자로 남기지 않는다');
  list = addNumberChecks(list, { line, turns, now: '2026-10-21', makeId });
  assert.equal(list.length, 1, '다시 해도 같은 숫자는 하나');
  assert.equal(list[0].createdAt, '2026-10-20');
  assert.equal(openNumberChecks(list).length, 1);
  list = fillNumberCheck(list, list[0].id, ' 5% ', '2026-10-22');
  assert.equal(list[0].value, '5%');
  assert.equal(openNumberChecks(list).length, 0);
});

test('fillTemplate: 비워 둔 자리를 다 채워야 문장이 된다', () => {
  const t = '담당 채널 매출이 {전년 매출}에서 12% 늘었고, 시장 성장률 {같은 기간 시장 성장률}보다 높았습니다';
  assert.deepEqual(templateNeeds(t), ['전년 매출', '같은 기간 시장 성장률']);
  assert.equal(fillTemplate(t, { '전년 매출': '80억 원' }), null);
  assert.equal(fillTemplate(t, { '전년 매출': '80억 원', '같은 기간 시장성장률': '5%' }), '담당 채널 매출이 80억 원에서 12% 늘었고, 시장 성장률 5%보다 높았습니다');
  const list = [
    { id: 'a', line: '매출 12% 성장', need: '전년 매출', question: '', value: '80억 원', template: t, createdAt: '' },
    { id: 'b', line: '매출 12% 성장', need: '같은 기간 시장 성장률', question: '', value: '5%', createdAt: '' },
  ];
  assert.match(completedLine(list, '매출 12% 성장') ?? '', /80억 원에서 12%/);
});

test('applyLine: 원래 줄을 바꾸고, 못 찾으면 카드 결과에 붙인다. 이력서에서 못 찾으면 그대로', () => {
  const p = profile({ experiences: [card()], resumeText: '- 담당 채널 매출 전년 대비 12% 성장' });
  const next = applyLine(p, { kind: 'card', cardId: 'c1', field: 'result' }, '담당 채널 매출 전년 대비 12% 성장.', '시장 성장률 5%일 때 담당 채널 매출 12% 성장.', 'now');
  assert.match(next.experiences[0].result, /^시장 성장률 5%일 때/);
  assert.match(next.experiences[0].result, /반품률 개선/);
  const titled = applyLine(p, { kind: 'card', cardId: 'c1', field: 'title' }, '편의점 채널 영업관리', '새 문장', 'now');
  assert.equal(titled.experiences[0].title, '편의점 채널 영업관리', '제목은 바꾸지 않는다');
  assert.match(titled.experiences[0].result, /새 문장$/);
  const resume = applyLine(p, { kind: 'resume' }, '담당 채널 매출 전년 대비 12% 성장', '시장 대비 7%p 높은 12% 성장', 'now');
  assert.equal(resume.resumeText, '- 시장 대비 7%p 높은 12% 성장');
  assert.equal(applyLine(p, { kind: 'resume' }, '없는 줄', '새 줄', 'now'), p);
});
