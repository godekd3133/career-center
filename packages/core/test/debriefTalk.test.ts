import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanDebriefReview, enoughTold, mergeTold, repeatedSlips, toldText, type DebriefTold } from '../src/debriefTalk.ts';
import { type DebriefReview } from '../src/debriefTalk.schema.ts';
import type { Debrief } from '../src/journey.ts';

const TOLD = '대표님이 대기업 방식 아니냐고 물으셔서 대기업에서 배운 프로세스를 가볍게 적용하겠다고 했어요. 왜 나오셨냐에는 조직 개편이 있었고 새로운 도전을 하고 싶었다고 했습니다.';

const item = (o: Partial<DebriefReview['items'][number]>): DebriefReview['items'][number] => ({
  question: '너무 대기업 방식 아니에요?',
  said: '대기업에서 배운 프로세스를 가볍게 적용하겠다고 했어요.',
  quote: '대기업에서 배운 프로세스를 가볍게 적용하겠다',
  slip: 'vague',
  heard: '무엇을 바꿀지 없이 원칙만 말해서 결국 대기업 방식으로 들렸을 수 있어요.',
  next: '처음 석 달은 (상위 품목 수)개 품목 단가만 제가 직접 정리하겠습니다.',
  followUp: "그 '가볍게'가 구체적으로 뭔데요?",
  ...o,
});

test('털어놓은 말 모양과 충분히 말했는지', () => {
  assert.equal(toldText([{ question: '왜 나오셨어요?', said: '조직 개편이 있었다고 했어요' }, { question: '자기소개', said: ' ' }], ''), '[질문] 왜 나오셨어요?\n[내가 한 답] 조직 개편이 있었다고 했어요');
  assert.match(toldText([{ question: 'q', said: 'a' }], '연봉 얘기도 나왔어요'), /\[그 밖에 기억나는 것\]\n연봉 얘기도 나왔어요/);
  assert.equal(toldText([], '그냥 쭉 말한 것'), '그냥 쭉 말한 것');
  assert.equal(enoughTold('[질문] 자기소개\n[내가 한 답] 네'), false);
  assert.equal(enoughTold(TOLD), true);
});

test('인용이 털어놓은 말에 없으면 지우고, 같은 질문은 하나만, 잘 답한 질문은 다음엔 이렇게를 비운다', () => {
  const r = cleanDebriefReview(
    {
      items: [
        item({}),
        item({ question: '너무  대기업 방식 아니에요?' }),
        item({ question: '왜 나오셨어요?', quote: '희망퇴직이라서요', slip: 'dodge' }),
        item({ question: '연봉은요?', quote: '', slip: 'ok', next: '이건 지워져야 해요' }),
        item({ question: ' ', slip: 'ok' }),
      ],
      pattern: '두 답 모두 무엇을 할지가 빠졌어요',
    },
    TOLD,
  );
  assert.deepEqual(
    r.items.map((i) => i.question),
    ['너무 대기업 방식 아니에요?', '왜 나오셨어요?', '연봉은요?'],
  );
  assert.equal(r.items[0].quote, '대기업에서 배운 프로세스를 가볍게 적용하겠다');
  assert.equal(r.items[1].quote, '');
  assert.equal(r.items[2].next, '');
  // vague와 dodge로 서로 다르니 이번 면접 안 되풀이는 말하지 않는다
  assert.equal(r.pattern, '');
  const twice = cleanDebriefReview({ items: [item({}), item({ question: '왜 나오셨어요?', slip: 'vague' })], pattern: '두 답 모두 무엇을 할지가 빠졌어요' }, TOLD);
  assert.equal(twice.pattern, '두 답 모두 무엇을 할지가 빠졌어요');
});

const base: Debrief = { id: 'd1', date: '2026-08-28', round: '1차 면접', questions: [{ text: '너무 대기업 방식 아니에요?', felt: 'good' }], outcome: 'waiting', note: '' };
const told = (slips: DebriefReview['items'][number]['slip'][]): DebriefTold => ({ at: '2026-08-28T12:00:00Z', transcript: TOLD, pattern: '', items: slips.map((slip, i) => item({ question: `질문 ${i}`, slip })) });

test('복기에 합치기: 새 질문은 더하고 넘어진 질문은 아쉬워요로', () => {
  const t: DebriefTold = { ...told([]), items: [item({ slip: 'vague' }), item({ question: '왜 나오셨어요?', slip: 'ok' })] };
  const d = mergeTold(base, t);
  assert.deepEqual(d.questions, [
    { text: '너무 대기업 방식 아니에요?', felt: 'meh' },
    { text: '왜 나오셨어요?', felt: 'good' },
  ]);
  assert.equal(d.told, t);
});

test('여러 면접에 걸쳐 같은 데서 넘어지는지 센다 (한 면접 안 여러 번은 한 번)', () => {
  const goals = [
    { company: 'A산업', debriefs: [{ ...base, told: told(['long', 'long', 'vague']) }] },
    { company: 'B정밀', debriefs: [{ ...base, id: 'd2', told: told(['long', 'ok']) }, { ...base, id: 'd3' }] },
    { company: 'C부품', debriefs: [{ ...base, id: 'd4', told: told(['vague', 'defensive']) }] },
  ];
  const r = repeatedSlips(goals);
  assert.deepEqual(
    r.map((x) => [x.slip, x.times]),
    [
      ['long', 2],
      ['vague', 2],
    ],
  );
  assert.deepEqual(r[0].companies, ['A산업', 'B정밀']);
  assert.deepEqual(repeatedSlips([]), []);
});
