import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanScreenQuestions, isDesignRole, screenContext, screenGaps, screenOfQuestion, screenSessionQuestions, type ScreenQuestion } from '../src/screenAsk.ts';

const q = (o: Partial<ScreenQuestion>): ScreenQuestion => ({ screen: 1, element: '홈 상단 카드 목록', kind: 'choice', question: '여기는 리스트로 해도 됐을 것 같은데, 카드를 고른 이유가 있어요?', intent: '고른 이유', ...o });

test('없는 화면, 같은 요소를 같은 종류로 두 번, 넘기기 두 번은 버리고 먼저 할 일부터 둔다', () => {
  const out = cleanScreenQuestions(
    [
      q({ kind: 'check', question: '그 카드 레이아웃은 테스트에서 확인됐어요?' }),
      q({}),
      q({ element: '홈 상단  카드 목록', question: '카드 다시' }),
      q({ screen: 3, question: '없는 화면' }),
      q({ kind: 'handoff', question: '개발자한테 어떻게 넘겼어요?' }),
      q({ screen: 2, kind: 'handoff', question: '또 넘기기' }),
      q({ screen: 2, kind: 'first', element: '기록 화면', question: '이 화면에서 사용자가 제일 먼저 할 일은 뭐예요?' }),
    ],
    2,
  );
  assert.deepEqual(
    out.map((x) => x.kind),
    ['first', 'choice', 'check', 'handoff'],
  );
  assert.equal(out[0].screen, 2);
});

test('화면 설명 묶음과 모의면접 질문, 질문 아이디의 화면 번호', () => {
  const ctx = screenContext([{ caption: '홈 화면, 대출 상태 보기', seen: '상단에 카드 3개, 하단 탭 4개' }, { caption: '', seen: '' }], '핀테크 신규 서비스');
  assert.match(ctx, /프로젝트: 핀테크 신규 서비스/);
  assert.match(ctx, /1번 화면: 홈 화면, 대출 상태 보기\n {2}보이는 것: 상단에 카드 3개/);
  assert.match(ctx, /2번 화면: 설명 없음/);
  const qs = screenSessionQuestions([q({ screen: 2 })]);
  assert.equal(qs[0].id, 'scr1_2');
  assert.equal(qs[0].basis, '2번 화면의 홈 상단 카드 목록');
  assert.equal(qs[0].category, 'technical');
  assert.equal(screenOfQuestion('scr1_2-f'), 2);
  assert.equal(screenOfQuestion('q1'), null);
});

test('화면마다 답한 곳과 못 한 곳 (꼬리질문까지 답했으면 나은 점수)', () => {
  const questions = screenSessionQuestions([q({ screen: 1 }), q({ screen: 1, kind: 'check', element: '홈 카드' }), q({ screen: 2, kind: 'first', element: '기록 화면' })]);
  const ans = (id: string, contentScore?: number) => ({ question: { ...questions[0], id }, feedback: contentScore === undefined ? undefined : { contentScore } }) as never;
  const gaps = screenGaps({ questions, answers: [ans('scr1_1', 40), ans('scr1_1-f', 70), ans('scr2_1', 50), ans('scr3_2')] });
  assert.deepEqual(gaps[1], [
    { kind: '고른 이유와 다른 안', element: '홈 상단 카드 목록', answered: true },
    { kind: '확인했는지', element: '홈 카드', answered: false },
  ]);
  // 평가를 못 받은 답은 세지 않는다
  assert.equal(gaps[2], undefined);
});

test('디자인 직무인지', () => {
  for (const r of ['프로덕트 디자인', 'UX/UI 디자이너', 'BX 디자인', '모션 디자인', 'Product Designer']) assert.ok(isDesignRole(r), r);
  for (const r of ['게임 클라이언트 개발', '영업관리', '마케팅', '']) assert.ok(!isDesignRole(r), r);
});
