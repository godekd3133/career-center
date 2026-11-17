import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSpeech,
  countEnglishHedges,
  countEnglishWords,
  detectEnglishFillers,
  detectEnglishRepetitions,
  englishPracticeHint,
  isEnglish,
  numbersNotInSource,
  observeAnswer,
  type AnswerRecord,
} from '../src/index.ts';

const count = (hits: { word: string; count: number }[], word: string) => hits.find((h) => h.word === word)?.count ?? 0;

test('영어 말버릇: um, uh와 낱말 말버릇을 센다', () => {
  const hits = detectEnglishFillers('Um, I worked in sales for six years, uh, and like, I managed key accounts, you know, in the convenience channel.');
  assert.equal(count(hits, 'um'), 1);
  assert.equal(count(hits, 'uh'), 1);
  assert.equal(count(hits, 'like'), 1);
  assert.equal(count(hits, 'you know'), 1);
});

test('영어 말버릇: 정상 문장의 like와 you know는 세지 않는다', () => {
  const hits = detectEnglishFillers("I'd like to join your team. It looks like a great fit, and I like working with retailers. Do you know what I mean? I know how you know the market.");
  assert.equal(count(hits, 'like'), 0);
  assert.equal(count(hits, 'you know'), 0);
});

test('영어 말버릇: 들린 그대로가 아니면 um, uh는 세지 않는다', () => {
  const hits = detectEnglishFillers('Um, so like, I led the project, you know.', false);
  assert.equal(count(hits, 'um'), 0);
  assert.equal(count(hits, 'like'), 1);
  assert.equal(count(hits, 'you know'), 1);
});

test('영어 되풀이와 흐린 말', () => {
  assert.deepEqual(detectEnglishRepetitions('I I managed the the key accounts'), ['i i', 'the the']);
  assert.deepEqual(detectEnglishRepetitions('It was very very important'), []);
  assert.equal(countEnglishHedges('I maybe kind of helped, I guess. I think it went well.'), 3);
  assert.equal(countEnglishWords("I've worked 6 years in sales, growing revenue 12%."), 9);
});

test('analyzeSpeech lang=en: 분당 단어로 재고 한국어 말버릇은 세지 않는다', () => {
  // 60초에 130단어 → 분당 130단어
  const words = Array.from({ length: 130 }, (_, i) => (i % 10 === 0 ? 'sales' : 'word')).join(' ');
  const m = analyzeSpeech({ transcript: words, durationMs: 60_000, timeLimitSec: 60, verbatim: true, lang: 'en' });
  assert.equal(m.lang, 'en');
  assert.equal(m.wordsPerMin, 130);
  assert.equal(m.paceStatus, 'ok');
  assert.equal(m.language, undefined);
  const fast = analyzeSpeech({ transcript: words, durationMs: 30_000, timeLimitSec: 60, verbatim: true, lang: 'en' });
  assert.equal(fast.paceStatus, 'fast');
  assert.ok(fast.notes.some((n) => n.includes('단어')));
  // 한국어 말버릇("그", "저")은 영어 답에서 세지 않는다
  const ko = analyzeSpeech({ transcript: 'um so I I led the team and like, we grew sales a lot', durationMs: 10_000, timeLimitSec: 30, verbatim: true, lang: 'en' });
  assert.equal(count(ko.fillers, 'um'), 1);
  assert.equal(count(ko.fillers, 'like'), 1);
  assert.deepEqual(ko.repetitions, ['i i']);
});

test('analyzeSpeech: 언어가 없으면 그대로 한국어로 잰다', () => {
  const m = analyzeSpeech({ transcript: '음 저는 영업관리 육 년 차입니다 음 그러니까 편의점 채널을 맡았어요', durationMs: 10_000, timeLimitSec: 30, verbatim: true });
  assert.equal(m.lang, undefined);
  assert.ok(m.fillerTotal >= 2);
});

test('영어 답변은 약점 지도의 말하기 약점에 넣지 않는다', () => {
  const metrics = analyzeSpeech({ transcript: 'um um um like, you know, I did sales um', durationMs: 20_000, timeLimitSec: 60, verbatim: true, lang: 'en' });
  const rec = { questionId: 'q1', question: { id: 'q1', text: 'Tell me about yourself.', category: 'intro', intent: '', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null }, transcript: '', rawTranscript: '', segments: [], pauses: [], durationMs: 20_000, metrics } as unknown as AnswerRecord;
  assert.deepEqual(observeAnswer(rec), []);
});

test('영어 면접 권하기: 공고와 회사 소개에서 찾는다', () => {
  assert.match(englishPracticeHint({ postingText: '2차 면접은 영어 면접으로 진행됩니다.' })!.reason, /영어 면접/);
  assert.match(englishPracticeHint({ postingText: '', research: { companySummary: '글로벌 음료 브랜드를 파는 외국계 소비재 회사예요.' } })!.reason, /외국계/);
  assert.ok(englishPracticeHint({ postingText: 'Business level English required' }));
  assert.equal(englishPracticeHint({ postingText: '편의점 채널 영업관리, 운전면허 필수' }), null);
  assert.equal(isEnglish({ language: 'en' }), true);
  assert.equal(isEnglish({}), false);
});

test('영어 초안 숫자 확인: 바탕 글에 없는 숫자만 집는다', () => {
  const src = '음료 회사 영업관리 6년 차, 편의점 채널 매출 12% 성장';
  assert.deepEqual(numbersNotInSource("I've worked in sales for 6 years and grew revenue by 12%.", src), []);
  assert.deepEqual(numbersNotInSource('I grew revenue by 15% across three regions, one of the largest.', src), ['15%', 'three']);
});
