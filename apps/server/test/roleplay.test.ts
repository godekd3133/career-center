import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRoleplayReview, cleanRoleplayTurn } from '../src/roleplay.ts';
import type { RoleplayLine, RoleplayReview, RoleplaySetup } from '@cc/core';

const setup: RoleplaySetup = {
  customerRole: '편의점 점주',
  customerName: '박 사장님',
  place: '오후 3시, 편의점 계산대 앞',
  product: '꼬북칩 새 맛',
  fromCompany: true,
  brief: '꼬북칩 새 맛을 편의점 점주에게 입점시켜 보세요.',
  personality: '말이 짧아요',
  hiddenNeed: '과자 칸이 꽉 차서 하나를 빼야 해요',
  needQuestions: ['요즘 과자 칸은 어떠세요?'],
  objections: ['저 과자 많은데요'],
  opening: '네, 무슨 일이세요?',
};
const history: RoleplayLine[] = [
  { speaker: 'customer', text: '네, 무슨 일이세요?' },
  { speaker: 'me', text: '이번에 꼬북칩 새 맛이 나왔는데 정말 맛있습니다.' },
  { speaker: 'customer', text: '저 과자 많은데요?' },
  { speaker: 'me', text: '그래도 이건 다릅니다.' },
];
const review = (over: Partial<RoleplayReview> = {}): RoleplayReview => ({
  headline: '장점만 말했어요',
  listening: {
    level: 'none',
    comment: '고객 말을 흘렸어요',
    moments: [
      { customer: '저 과자 많은데요', mine: '그래도 이건 다릅니다.', took: false, comment: '받지 않았어요' },
      { customer: '비싸네요', mine: '그래도 이건 다릅니다.', took: false, comment: '지어낸 고객 말' },
    ],
  },
  needFound: false,
  needComment: '물어보지 않았어요',
  fix: { point: '먼저 물어보세요', before: '그래도 이건 다릅니다.', after: '과자 칸은 요즘 어떠세요?' },
  good: '',
  ...over,
});

test('대화에 없는 인용은 빼고, 대화 중 털어놓았으면 숨은 사정을 찾은 것으로 본다', () => {
  const r = cleanRoleplayReview(review(), { setup, history, revealed: true });
  assert.equal(r.listening.moments.length, 1);
  assert.equal(r.listening.moments[0].customer, '저 과자 많은데요');
  assert.equal(r.needFound, true);
  assert.equal(r.fix.before, '그래도 이건 다릅니다.');
});

test('바꾼 말에 지원자가 말하지 않은 숫자가 있으면 비운다', () => {
  const r = cleanRoleplayReview(review({ fix: { point: '숫자를 대세요', before: '없는 말이에요', after: '마진이 30% 남습니다.' } }), { setup, history, revealed: false });
  assert.equal(r.fix.before, '');
  assert.equal(r.fix.after, '');
  assert.equal(r.fix.point, '숫자를 대세요');
});

test('고객 대사의 화자 이름, 괄호 속 행동, 따옴표를 걷어 내고 초반엔 끝내지 않는다', () => {
  const t = cleanRoleplayTurn({ reply: '박 사장님: "(한숨) 저 그거 많은데요."', mood: 'cold', needRevealed: false, ended: true }, { setup, last: false, myTurns: 1 });
  assert.equal(t.reply, '저 그거 많은데요.');
  assert.equal(t.ended, false);
  assert.equal(cleanRoleplayTurn({ reply: '다음에 오세요', mood: 'cold', needRevealed: false, ended: false }, { setup, last: true, myTurns: 6 }).ended, true);
});
