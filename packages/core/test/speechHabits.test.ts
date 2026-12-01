import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conjunctionsIn, countSentences, countSpokenHedges, dominantHedge, habitWordsIn, markHabits, openerOf, sentenceAround, stumblesIn } from '../src/speechHabits.ts';

const count = (hits: { word: string; count: number }[], word: string) => hits.find((h) => h.word === word)?.count ?? 0;

test('말버릇: 같은 소리의 여러 꼴을 한 말로 센다', () => {
  const hits = habitWordsIn('음 저는 으음 카페에서 음.. 일했고 음음 그때 어 어어 어... 배웠어요');
  assert.equal(count(hits, '음'), 4);
  assert.equal(count(hits, '어'), 3);
  assert.equal(count(hits, '으음'), 0, '꼴마다 따로 세지 않는다');
  assert.equal(count(hits, '음/어'), 0);
});

test('말버릇: "일단", "뭔가", "솔직히"처럼 습관이 되기 쉬운 말도 센다', () => {
  const hits = habitWordsIn('일단 저는 일단 데이터를 봤고 뭔가 이상해서 솔직히 놀랐어요. 아무튼 고쳤어요.');
  assert.equal(count(hits, '일단'), 2);
  assert.equal(count(hits, '뭔가'), 1);
  assert.equal(count(hits, '솔직히'), 1);
  assert.equal(count(hits, '아무튼'), 1);
});

test('말버릇: "좀", "그냥"은 한 답에 두 번 넘게 나올 때만, "그 프로젝트"의 "그"는 세지 않는다', () => {
  assert.equal(count(habitWordsIn('좀 늦었어요'), '좀'), 0);
  assert.equal(count(habitWordsIn('좀 늦었고 좀 서둘렀어요'), '좀'), 2);
  assert.equal(count(habitWordsIn('그 프로젝트에서 저는 기획을 맡았어요'), '그'), 0);
  assert.equal(count(habitWordsIn('그, 프로젝트에서 그... 기획을 맡았어요'), '그'), 2);
  // "저 저 저는"은 말버릇이 아니라 말이 막힌 것
  assert.equal(count(habitWordsIn('저 저 저는 기획을 맡았어요'), '저'), 0);
});

test('말버릇: 여러 낱말로 된 말버릇도 낱말 경계에서만 센다', () => {
  const hits = habitWordsIn('어떻게 보면 제가 맡은 건 그런 거였고 뭐라고 해야 할까 조율이었어요. 그런 게임은 아니에요');
  assert.equal(count(hits, '어떻게 보면'), 1);
  assert.equal(count(hits, '뭐라고 해야 할까'), 1);
  assert.equal(count(hits, '그런 게'), 0, '"그런 게임"은 세지 않는다');
});

test('첫마디: 말버릇이나 이어 주는 말로 시작할 때만 그 말을 돌려준다', () => {
  assert.equal(openerOf('일단 저는 마케팅을 골랐어요'), '일단');
  assert.equal(openerOf('으음.. 저는 마케팅을 골랐어요'), '음');
  assert.equal(openerOf('그래서 저는 마케팅을 골랐어요'), '그래서');
  assert.equal(openerOf('저는 마케팅을 골랐어요'), null);
  assert.equal(openerOf('네 안녕하세요'), null);
  assert.equal(openerOf('그 프로젝트는 제가 맡았어요'), null, '지시어로 쓴 "그"는 첫마디 말버릇이 아니다');
  assert.equal(openerOf('그, 프로젝트는 제가 맡았어요'), '그');
  assert.equal(openerOf(''), null);
});

test('흐린 말끝: 받아쓰기에 흔한 "거 같아요", 붙여 쓴 "것같습니다"도 세고 한 번만 센다', () => {
  assert.equal(countSpokenHedges('잘한 것 같습니다'), 1);
  assert.equal(countSpokenHedges('잘한 거 같아요'), 1);
  assert.equal(countSpokenHedges('잘한것같습니다'), 1);
  assert.equal(countSpokenHedges('잘한거같아요'), 1);
  assert.equal(countSpokenHedges('그런 것 같아요'), 1, '"그런 것 같"을 두 번 세지 않는다');
  assert.equal(countSpokenHedges('아마 될 듯해요. 어쩌면 나름 잘 모르겠어요'), 5);
  assert.equal(countSpokenHedges('과거 같은 경우에는 달랐어요'), 0, '"과거 같은"은 흐린 말끝이 아니다');
  assert.equal(countSpokenHedges('친구와 같이 했어요. 아마존에서 샀어요'), 0);
});

test('흐린 말끝: 가장 많이 쓴 꼴을 화면에 쓸 말로 돌려준다', () => {
  assert.equal(dominantHedge(['잘한 것 같아요', '좋았던 거 같아요. 아마 맞아요']), '것 같아요');
  assert.equal(dominantHedge(['아마 맞아요. 아마 그럴 거예요']), '아마');
  assert.equal(dominantHedge(['맞아요']), null);
});

test('문장 수: 문장부호가 없는 받아쓰기도 말끝으로 나눈다', () => {
  assert.equal(countSentences('저는 기획을 맡았어요. 결과가 좋았어요.'), 2);
  assert.equal(countSentences('저는 기획을 맡았어요 결과가 좋았어요 다음에도 하고 싶어요'), 3);
  assert.equal(countSentences('작년보다 매출을 늘렸습니다'), 1, '"작년보다"의 "다"는 문장 끝이 아니다');
  assert.equal(countSentences('바다 근처에서 일했다 그리고 배웠다'), 2, '"바다"는 문장 끝이 아니다');
  assert.equal(countSentences('그러니까 제가 맡았는데요 결과가 좋았습니다'), 2);
  assert.equal(countSentences(''), 0);
  assert.equal(countSentences('기획'), 1);
});

test('이어 주는 말: 낱말 그대로 쓴 접속 말만 센다', () => {
  const hits = conjunctionsIn('그래서 제가 맡았고 그리고 그래서 끝냈어요. 근데 그래서인지 좋았어요');
  assert.equal(count(hits, '그래서'), 2, '"그래서인지"는 세지 않는다');
  assert.equal(count(hits, '그리고'), 1);
  assert.equal(count(hits, '근데'), 1);
  assert.equal(count(conjunctionsIn('그러니까 제가 했어요'), '그러니까'), 0, '"그러니까"는 말버릇에서 센다');
});

test('말이 막힌 곳: 막혀서 다시 말한 낱말을 돌려준다', () => {
  const s = stumblesIn('제 제가 맡은 데, 데이터베이스를 저 저 저는 작년에, 아니 재작년에 만들었어요');
  assert.deepEqual(
    s.map((x) => x.word),
    ['제가', '데이터베이스를', '저는', '재작년에'],
  );
  assert.equal(stumblesIn('정말 정말 좋았어요').length, 0, '강조로 되풀이한 말은 세지 않는다');
});

test('보기 문장: 그 말이 든 문장만 잘라 오고, 길면 가운데를 남긴다', () => {
  const text = '저는 기획을 맡았어요. 일단 데이터를 봤어요. 결과가 좋았어요.';
  assert.equal(sentenceAround(text, text.indexOf('일단')), '일단 데이터를 봤어요.');
  const long = `${'가나다 '.repeat(40)}일단 ${'라마바 '.repeat(40)}`;
  const cut = sentenceAround(long, long.indexOf('일단'));
  assert.ok(cut.length <= 92, `${cut.length}자`);
  assert.ok(cut.includes('일단'));
  assert.ok(cut.startsWith('…') && cut.endsWith('…'));
});

test('"그런 거 같아요"는 흐린 말끝으로만 세고 말버릇 "그런 거"로 또 세지 않는다', () => {
  assert.equal(count(habitWordsIn('그런 거 같아요 그런 거 같아요'), '그런 거'), 0);
  assert.equal(countSpokenHedges('그런 거 같아요'), 1);
  assert.equal(count(habitWordsIn('제가 맡은 건 그런 거, 정리하는 일이었어요'), '그런 거'), 1);
});

test('"그럴듯하게"는 흐린 말끝이 아니고, 띄어 쓴 "그럴 듯해요"는 흐린 말끝이다', () => {
  assert.equal(countSpokenHedges('그럴듯하게 설명했습니다'), 0);
  assert.equal(countSpokenHedges('그럴 듯해요'), 1);
});

test('칠하기: 셀 때와 같은 규칙으로 칠한다 ("그 음"의 "그"는 칠하고, "저 저는"은 칠하지 않는다)', () => {
  const text = '그 음 저는 그 음 개발자입니다';
  assert.equal(count(habitWordsIn(text), '그'), 2);
  assert.equal(markHabits(text, { words: ['그'] }).filter((s) => s.kind).length, 2);
  assert.equal(markHabits('저 저 저는 했어요', { words: ['저'] }).filter((s) => s.kind).length, 0);
});

test('칠하기: 고른 말버릇의 여러 꼴과 흐린 말끝 자리를 나눈다', () => {
  const spans = markHabits('으음 저는 일단 했는데 잘된 거 같아요', { words: ['음', '일단'], hedges: true });
  assert.deepEqual(
    spans.filter((s) => s.kind).map((s) => [s.text, s.kind]),
    [['으음', 'filler'], ['일단', 'filler'], ['거 같아요', 'hedge']],
  );
  assert.equal(spans.map((s) => s.text).join(''), '으음 저는 일단 했는데 잘된 거 같아요', '나눈 조각을 이으면 원문 그대로');
  // 고르지 않은 말은 칠하지 않는다
  assert.equal(markHabits('음 저는', { words: ['일단'] }).filter((s) => s.kind).length, 0);
});
