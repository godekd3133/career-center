import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOREIGN_DEFAULT_PICK, FOREIGN_PICK_MAX, FOREIGN_QUESTIONS, foreignSessionQuestions, PERSONAL_CARD, RE_ASK_LINES, speechRateOf, VISA_CARD } from '../src/foreignAsk.ts';
import { isOffLimitsQuestion } from '../src/tough.ts';

test('고정 질문: 풀이 단어는 질문에 그대로 있고, 물어서는 안 되는 질문은 없다', () => {
  assert.ok(FOREIGN_QUESTIONS.length >= 6 && FOREIGN_QUESTIONS.length <= 7);
  assert.equal(new Set(FOREIGN_QUESTIONS.map((q) => q.id)).size, FOREIGN_QUESTIONS.length);
  for (const q of FOREIGN_QUESTIONS) {
    assert.ok(!isOffLimitsQuestion(q.text), q.text);
    assert.ok(q.glossary.length >= 2 && q.glossary.length <= 4, q.id);
    for (const g of q.glossary) assert.ok(q.text.includes(g.word), `${q.id}: ${g.word}`);
    assert.ok(q.worry.trim() && q.check.trim());
  }
  // 술을 얼마나 마시는지는 묻지 않는다
  assert.ok(FOREIGN_QUESTIONS.every((q) => !/주량|얼마나 마시/.test(q.text)));
  // 길고 빠른 업무 질문은 되물어 확인했는지를 본다
  const fast = FOREIGN_QUESTIONS.find((q) => q.id === 'fast-check')!;
  assert.match(fast.check, /되물어 확인했는지/);
  assert.ok(fast.glossary.some((g) => g.word === '선적 서류'));
});

test('보이는 글에 가운뎃점이나 AI 티 나는 말이 없다', () => {
  const texts = [
    ...FOREIGN_QUESTIONS.flatMap((q) => [q.label, q.text, q.worry, ...q.glossary.flatMap((g) => [g.word, g.easy])]),
    VISA_CARD.title,
    ...VISA_CARD.lines,
    VISA_CARD.source,
    VISA_CARD.answer,
    PERSONAL_CARD.title,
    ...PERSONAL_CARD.lines,
    PERSONAL_CARD.example,
    ...RE_ASK_LINES,
  ];
  for (const t of texts) assert.doesNotMatch(t, /·|근거|증거|기준|역량/, t);
});

test('비자 안내는 숫자 요건 없이 공식 확인처를 붙인다', () => {
  assert.ok(VISA_CARD.lines.length >= 3 && VISA_CARD.lines.length <= 4);
  assert.ok(VISA_CARD.lines.every((l) => !/\d/.test(l.replace('E-7', ''))));
  assert.match(VISA_CARD.source, /hikorea\.go\.kr/);
  assert.match(VISA_CARD.source, /1345/);
});

test('고른 질문을 목록 순서로 5개까지, 풀이와 면접관 걱정을 담아 바꾼다', () => {
  assert.equal(FOREIGN_DEFAULT_PICK.length, FOREIGN_PICK_MAX);
  const qs = foreignSessionQuestions(['fast-check', 'why-korea']);
  assert.deepEqual(
    qs.map((q) => q.id),
    ['fx-why-korea', 'fx-fast-check'],
  );
  assert.match(qs[1].intent, /^면접관이 걱정하는 것: /);
  assert.ok(qs[1].glossary?.some((g) => g.easy === '물건을 배로 보낼 때 쓰는 서류'));
  assert.equal(foreignSessionQuestions(FOREIGN_QUESTIONS.map((q) => q.id)).length, FOREIGN_PICK_MAX);
  assert.deepEqual(foreignSessionQuestions(['없는 질문']), []);
});

test('읽어 주기 빠르기: 고르지 않으면 보통', () => {
  assert.equal(speechRateOf({}), 1);
  assert.ok(speechRateOf({ speechPace: 'slow' }) < 1);
  assert.equal(speechRateOf({ speechPace: 'normal' }), 1);
  assert.ok(speechRateOf({ speechPace: 'fast' }) > 1);
});
