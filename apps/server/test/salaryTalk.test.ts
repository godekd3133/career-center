import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSalaryLine, cleanSalaryReview, salaryReviewPrompt, salaryTurnPrompt, type SalaryTalkArgs } from '../src/salaryTalk.ts';

const args = (patch: Partial<SalaryTalkArgs> = {}): SalaryTalkArgs => ({
  company: '한빛정밀',
  role: '구매팀장',
  asker: 'ceo',
  scene: 'ask',
  current: '7천 초반',
  offer: '',
  history: [
    { speaker: 'interviewer', text: '지금 연봉은 어느 정도세요?' },
    { speaker: 'me', text: '7천 초반입니다. 성과급은 빼고요.' },
  ],
  ...patch,
});

test('cleanSalaryLine: 지원자가 말하지 않은 금액이 든 대사는 기본 대사로', () => {
  const bad = cleanSalaryLine({ line: '저희 팀장급은 보통 5천 5백이에요.', ended: false }, args(), false);
  assert.doesNotMatch(bad.line, /5천/);
  const ok = cleanSalaryLine({ line: '대표: "7천 초반이면 저희가 바로 맞추기는 어렵네요."', ended: false }, args(), false);
  assert.equal(ok.line, '7천 초반이면 저희가 바로 맞추기는 어렵네요.');
});

test('cleanSalaryLine: 첫 대사에서는 끝내지 않고, 마지막 차례는 꼭 마무리', () => {
  assert.equal(cleanSalaryLine({ line: '지금 연봉은요?', ended: true }, args({ history: [] }), false).ended, false);
  assert.equal(cleanSalaryLine({ line: '검토해 볼게요.', ended: false }, args(), true).ended, true);
});

test('cleanSalaryLine: 제시 금액으로 정해 둔 숫자는 써도 된다', () => {
  const out = cleanSalaryLine({ line: '이사 직함으로 6천 5백 드리려고 해요.', ended: false }, args({ scene: 'lower', offer: '6천 5백', history: [] }), false);
  assert.match(out.line, /6천 5백/);
});

test('cleanSalaryReview: 인용은 내 말에 있을 때만, 예시에 말하지 않은 금액은 넣지 않는다', () => {
  const r = cleanSalaryReview({ headline: '숫자만 말하고 끝냈어요', fix: { quote: '7천 초반입니다.', point: '이유를 붙여요', after: '7천 초반이고, 성과급은 (성과급 포함 여부)예요.' }, good: '' }, args());
  assert.equal(r.fix.quote, '7천 초반입니다.');
  assert.match(r.fix.after, /7천 초반/);
  const made = cleanSalaryReview({ headline: '', fix: { quote: '면접관 말을 인용', point: '', after: '8천은 받고 싶다고 하세요.' }, good: '업계 평균 9천보다 낮게 불렀어요' }, args());
  assert.equal(made.fix.quote, '');
  assert.equal(made.fix.after, '');
  assert.equal(made.good, '');
});

test('프롬프트: 장면과 금액 규칙이 들어가고, 제시 금액이 없으면 숫자 없이 말하게 한다', () => {
  const p = salaryTurnPrompt(args({ scene: 'lower', history: [] }), false);
  assert.match(p, /이사 직함/);
  assert.match(p, /처음 꺼내세요/);
  assert.match(p, /금액을 말하지 말고/);
  assert.match(salaryTurnPrompt(args(), true), /마지막 말/);
  assert.match(salaryReviewPrompt(args()), /7천 초반입니다/);
});
