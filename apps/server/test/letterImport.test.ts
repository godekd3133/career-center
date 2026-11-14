import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLetterImport } from '../src/letterImport.ts';
import type { LetterImport } from '@cc/core';

const text = `토끼전자 자기소개서
1. 지원 동기 (500자)
저는 카페에서 2년 동안 일했습니다. 손님 반응을 보고 메뉴 설명 문구를 바꿨습니다. 그 뒤로 신메뉴 문의가 줄었습니다.
2. 입사 후 포부
고객의 말을 먼저 듣는 사람이 되겠습니다.

거북상사
지원 동기
카페에서 일하며 손님 반응을 보고 메뉴 설명 문구를 바꿨습니다. 엑셀로 재고 표를 만들었습니다.`;

const card = (patch: Partial<LetterImport['cards'][number]>): LetterImport['cards'][number] => ({
  title: '카페 메뉴 설명 문구 바꾸기',
  org: '카페',
  period: '2년',
  situation: '손님들이 신메뉴를 자주 물어봤어요.',
  action: '손님 반응을 보고 메뉴 설명 문구를 바꿨어요.',
  result: '신메뉴 문의가 줄었어요. 매출이 30% 올랐어요.',
  skills: ['엑셀', '포토샵'],
  quotes: ['손님 반응을 보고 메뉴 설명 문구를 바꿨습니다'],
  companies: ['토끼전자', '거북상사', '없는회사'],
  sameAs: '',
  ...patch,
});

test('답은 글에서 그대로 잘라 오고, 글에 없는 회사 이름은 비운다', () => {
  const r = cleanLetterImport(
    {
      letters: [
        { company: '토끼전자', question: '1. 지원 동기', answerStart: '저는 카페에서 2년 동안 일했습니다', answerEnd: '그 뒤로 신메뉴 문의가 줄었습니다.', },
        { company: '토끼전자', question: '입사 후 포부', answerStart: '고객의 말을 먼저 듣는 사람이 되겠습니다.', answerEnd: '고객의 말을 먼저 듣는 사람이 되겠습니다.' },
        { company: '사자물산', question: '지원 동기', answerStart: '카페에서 일하며 손님 반응을 보고', answerEnd: '엑셀로 재고 표를 만들었습니다.' },
        { company: '토끼전자', question: '지어낸 답', answerStart: '없는 첫 문장입니다', answerEnd: '없는 끝 문장입니다' },
        { company: '토끼전자', question: '같은 답', answerStart: '저는 카페에서 2년 동안 일했습니다', answerEnd: '그 뒤로 신메뉴 문의가 줄었습니다.' },
      ],
      cards: [],
    },
    { text, cards: [] },
  );
  assert.deepEqual(
    r.letters.map((l) => [l.company, l.question, l.text.slice(0, 10)]),
    [
      ['토끼전자', '지원 동기', '저는 카페에서 2년'],
      ['토끼전자', '입사 후 포부', '고객의 말을 먼저 '],
      ['', '지원 동기', '카페에서 일하며 손'],
    ],
  );
  assert.ok(r.letters[0].text.endsWith('그 뒤로 신메뉴 문의가 줄었습니다.'));
});

test('카드는 글에 있는 것만 남기고, 지어낸 숫자 문장은 빼고 알린다', () => {
  const r = cleanLetterImport(
    {
      letters: [{ company: '토끼전자', question: '지원 동기', answerStart: '저는 카페에서 2년 동안 일했습니다', answerEnd: '그 뒤로 신메뉴 문의가 줄었습니다.' }],
      cards: [
        card({}),
        card({ title: '글에 없는 봉사활동', quotes: ['봉사활동을 했습니다'] }),
        card({ title: '대회 대상 수상 경험', quotes: ['엑셀로 재고 표를 만들었습니다'] }),
        card({ title: '엑셀 재고 표', quotes: ['엑셀로 재고 표를 만들었습니다'], sameAs: '재고 관리', situation: '', action: '엑셀로 재고 표를 만들었어요.', result: '', skills: [] }),
      ],
    },
    { text, cards: [{ title: '재고 관리', detail: '' }] },
  );
  assert.deepEqual(r.cards.map((c) => c.title), ['카페 메뉴 설명 문구 바꾸기', '엑셀 재고 표']);
  const [a, b] = r.cards;
  assert.equal(a.result, '신메뉴 문의가 줄었어요.');
  assert.deepEqual(a.dropped, ['30']);
  assert.deepEqual(a.skills, ['엑셀']);
  assert.deepEqual(a.companies, ['토끼전자']);
  assert.equal(a.period, '2년');
  assert.equal(b.sameAs, '재고 관리');
});
