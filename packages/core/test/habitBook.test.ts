import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSpeech } from '../src/speech.ts';
import type { Morph } from '../src/language.ts';
import type { AnswerRecord, InterviewSession, SessionQuestion } from '../src/types.ts';
import { endingsLine, habitBook, habitHeadline, latencyLine, linkingLine, openerTip, unheardLine, type HabitBookInput } from '../src/habitBook.ts';

const NOW = new Date(2026, 10, 25, 21, 0);
/** d일 전 저녁 (기기 시간대) */
const ago = (d: number, h = 21) => new Date(2026, 10, 25 - d, h, 0).toISOString();

interface AnsOpts {
  category?: 'intro' | 'motivation' | 'experience' | 'technical' | 'culture' | 'situation' | 'past';
  verbatim?: boolean;
  typed?: boolean;
  en?: boolean;
  driving?: boolean;
  latencySec?: number;
  morphs?: Morph[];
}

let n = 0;
function ans(text: string, o: AnsOpts = {}): AnswerRecord {
  n += 1;
  const pauses = o.latencySec ? [{ startMs: 0, durationMs: o.latencySec * 1000 }] : [];
  const durationMs = 40_000 + (o.latencySec ?? 0) * 1000;
  const metrics = analyzeSpeech({ transcript: text, rawTranscript: text, durationMs, timeLimitSec: 90, pauses, verbatim: o.verbatim ?? true, driving: o.driving, lang: o.en ? 'en' : undefined, morphs: o.morphs });
  const question: SessionQuestion = { id: `q${n}`, text: `질문 ${n}`, category: o.category ?? 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };
  return { questionId: question.id, question, transcript: text, rawTranscript: text, segments: [], pauses, durationMs, metrics, ...(o.typed ? { typed: true } : {}) };
}

function sess(at: string, answers: AnswerRecord[]): InterviewSession {
  n += 1;
  return {
    id: `s${n}`,
    createdAt: at,
    provider: 'claude-subscription',
    target: { company: '오늘의 3분 면접', role: '기본기 연습', jobPostingText: '', extraNotes: '', interviewType: 'mixed', questionCount: answers.length },
    insight: { companySummary: '', talentTraits: [], roleExpectations: [], pastQuestions: [], sources: [], caveats: '' },
    questions: answers.map((a) => a.question),
    answers,
    status: 'completed',
    kind: 'drill',
    drill: 'daily',
  };
}

/** 하루에 한 답씩, days일 전부터 */
const daily = (texts: string[], o: AnsOpts = {}, from = texts.length) => texts.map((t, i) => sess(ago(from - i), [ans(t, o)]));
const book = (sessions: InterviewSession[], extra: Partial<HabitBookInput> = {}) => habitBook({ sessions, letters: [], now: NOW, ...extra });

const PLAIN = '저는 고객 반응을 보고 기획을 바꿨어요. 결과가 좋았어요.';

test('답변 4개면 아직 보여 주지 않고, 5개라도 하루에 몰리면 보여 주지 않는다', () => {
  const four = book(daily([PLAIN, PLAIN, PLAIN, PLAIN]));
  assert.equal(four.ready, false);
  assert.equal(four.counts.spoken, 4);
  assert.deepEqual(four.words, []);
  assert.equal(four.opener, null);

  const sameDay = book([sess(ago(1, 10), [ans(PLAIN), ans(PLAIN)]), sess(ago(1, 20), [ans(PLAIN), ans(PLAIN), ans(PLAIN)])]);
  assert.equal(sameDay.counts.spoken, 5);
  assert.equal(sameDay.counts.days, 1);
  assert.equal(sameDay.ready, false);

  assert.equal(book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN])).ready, true);
});

test('글로 한 답, 영어 답, 거의 받아 적히지 않은 답, 기간 밖의 답은 세지 않는다', () => {
  const b = book([
    ...daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN]),
    sess(ago(2), [ans(PLAIN, { typed: true })]),
    sess(ago(2), [ans('I led a small team and we shipped the feature early', { en: true })]),
    sess(ago(2), [ans('음')]),
    sess(ago(30), [ans(PLAIN)]),
  ]);
  assert.equal(b.counts.spoken, 5);
  assert.equal(b.range.weeks, 1);
  // 말로 했지만 받아 적히지 않은 답("음" 한 마디)은 따로 세어 화면이 알려 준다
  assert.equal(b.counts.unheard, 1);
  assert.equal(unheardLine(b), '받아 적힌 말이 거의 없어서 세지 않은 답이 1개 있어요. 마이크 가까이에서 또박또박 답하면 세져요.');
  assert.equal(unheardLine(book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN]))), null);
});

test('자주 쓰는 말: 같은 소리의 여러 꼴은 한 말로, 많이 쓴 순서로, 5번 넘은 말만', () => {
  const b = book(
    daily([
      '음 저는 일단 기획을 맡았어요. 결과가 좋았어요.',
      '으음 저는 일단 기획을 맡았어요. 결과가 좋았어요.',
      '음.. 저는 기획을 맡았어요. 일단 결과가 좋았어요.',
      '음 저는 기획을 맡았어요. 음 일단 결과가 좋았어요.',
      '음음 저는 기획을 맡았고 뭔가 일단 결과가 좋았어요.',
      '저는 기획을 맡았어요. 음 결과가 좋았어요.',
    ]),
  );
  assert.deepEqual(
    b.words.map((w) => [w.word, w.count, w.answers, w.of]),
    [
      ['음', 7, 6, 6],
      ['일단', 5, 5, 6],
    ],
    '"뭔가"는 한 번뿐이라 넣지 않는다',
  );
  // 보기 문장은 가장 최근 답에서, 그 말이 든 문장만
  assert.equal(b.words[0].example, '음 결과가 좋았어요.');
  assert.equal(b.words[1].example, '음음 저는 기획을 맡았고 뭔가 일단 결과가 좋았어요.');
});

test('브라우저 받아쓰기 답은 자주 쓰는 말과 첫마디에서 빠지고, 첫마디까지 걸린 시간에는 들어간다', () => {
  const browser = [1, 1, 1, 4, 4, 4].map((sec, i) => sess(ago(6 - i), [ans('음 일단 저는 기획을 맡았어요. 결과가 좋았어요.', { verbatim: false, latencySec: sec, category: sec === 1 ? 'experience' : 'motivation' })]));
  const b = book(browser);
  assert.equal(b.ready, true);
  assert.equal(b.counts.verbatim, 0);
  assert.deepEqual(b.words, []);
  assert.equal(b.opener, null);
  assert.ok(b.latency, '시간은 받아쓰기와 상관없이 잰다');
});

test('답을 시작하는 말: 30% 넘고 5번 넘을 때만, "저는"은 세지 않는다', () => {
  const texts = ['일단 저는 기획을 맡았어요.', '일단 결과가 아주 좋았어요.', '저는 기획을 끝까지 맡았어요.', '일단 저는 데이터를 봤어요.', '일단 고객을 직접 만났어요.', '일단 표를 새로 만들었어요.', '저는 끝까지 책임지고 해냈어요.', '네 저는 기획을 맡았어요.', '저는 거기서 많이 배웠어요.', '저는 발주표를 다시 고쳤어요.'];
  const b = book(daily(texts));
  assert.ok(b.opener);
  assert.equal(b.opener.word, '일단');
  assert.equal(b.opener.answers, 5);
  assert.equal(b.opener.of, 10);
  assert.deepEqual(b.opener.dots, [true, true, false, true, true, true, false, false, false, false], '오래된 답부터 그 말로 시작했는지');
  assert.equal(habitHeadline(b), '답 첫마디의 절반이 \'일단\'이에요.');
  assert.equal(openerTip(b.opener), '첫 문장을 미리 정해 두면 \'일단\' 없이 시작할 수 있어요.');

  // "저는"으로만 시작하면 없다
  assert.equal(book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN, PLAIN])).opener, null);
  // 4번이면 30%를 넘어도 없다
  assert.equal(book(daily(['일단 저는 기획을 맡았어요.', '일단 저는 기획을 맡았어요.', '일단 저는 기획을 맡았어요.', '일단 저는 기획을 맡았어요.', PLAIN, PLAIN])).opener, null);
});

const HEDGY = '저는 기획을 맡은 것 같아요. 결과가 좋았던 거 같아요.';
const LETTER = { text: '고객 반응을 분석해 매출을 12% 올렸습니다. 팀과 함께 기획을 맡았습니다. 끝까지 책임졌습니다.', label: '토스 자소서' };

test('글과 말: 자소서는 딱 잘라 썼는데 말할 때만 흐리면 두 문장을 나란히 보여 준다', () => {
  const b = book(daily([HEDGY, HEDGY, HEDGY, HEDGY, HEDGY]), { letters: [LETTER] });
  assert.ok(b.endings);
  assert.equal(b.endings.spokenPerAnswer, 2);
  assert.equal(b.endings.spokenPerSentence, 1);
  assert.equal(b.endings.writtenPerSentence, 0);
  assert.equal(b.endings.phrase, '것 같아요');
  assert.deepEqual(b.endings.writtenExample, { text: '고객 반응을 분석해 매출을 12% 올렸습니다.', label: '토스 자소서' }, '결과를 말한 문장을 고른다');
  assert.equal(b.endings.spokenExample, '저는 기획을 맡은 것 같아요.');
  assert.equal(endingsLine(b.endings), '글에서는 딱 잘라 쓰셨는데, 말할 때는 답마다 \'것 같아요\'가 2번씩 붙었어요.');
});

test('글과 말: 자소서에도 "것 같다"가 많거나, 자소서가 없으면 칸을 내지 않는다 (다른 칸은 그대로)', () => {
  const sessions = daily(['음 ' + HEDGY, '음 ' + HEDGY, '음 ' + HEDGY, '음 ' + HEDGY, '음 ' + HEDGY]);
  const hedgyLetter = { text: '팀에 도움이 된 것 같습니다. 많이 배운 것 같습니다.', label: '예전 자소서' };
  assert.equal(book(sessions, { letters: [hedgyLetter] }).endings, null);
  const none = book(sessions);
  assert.equal(none.endings, null);
  assert.equal(none.words[0]?.word, '음');
  assert.equal(none.opener?.word, '음');
});

test('글과 말: 자소서 형태소가 있으면 글 쪽은 형태소로 센다', () => {
  const morphs: Morph[] = [
    { form: '잘하', tag: 'VV', sent: 0 },
    { form: '것', tag: 'NNB', sent: 0 },
    { form: '같', tag: 'VA', sent: 0 },
    { form: '배우', tag: 'VV', sent: 1 },
    { form: '것', tag: 'NNB', sent: 1 },
    { form: '같', tag: 'VA', sent: 1 },
  ];
  // 글은 흐린 말끝이 없지만, 형태소로 보면 문장마다 하나씩 있다 (말과 차이가 없어 칸을 내지 않는다)
  assert.equal(book(daily([HEDGY, HEDGY, HEDGY, HEDGY, HEDGY]), { letters: [LETTER], letterMorphs: morphs }).endings, null);
});

test('질문마다 시작하기까지: 유형마다 평균을 내고, 운전 중 답은 빼고, 차이가 2초 넘을 때만', () => {
  const at = (sec: number, category: AnsOpts['category'], o: AnsOpts = {}) => ans(PLAIN, { latencySec: sec, category, ...o });
  const b = book([
    sess(ago(5), [at(1, 'experience'), at(4, 'motivation')]),
    sess(ago(4), [at(1.2, 'experience'), at(4.4, 'motivation')]),
    sess(ago(3), [at(0.8, 'experience'), at(4.2, 'motivation')]),
    sess(ago(2), [at(9, 'experience', { driving: true }), at(2, 'intro')]),
  ]);
  assert.ok(b.latency);
  assert.deepEqual(
    b.latency.byCategory.map((c) => [c.category, c.label, c.avgSec, c.answers]),
    [
      ['experience', '경험', 1, 3],
      ['motivation', '지원 동기', 4.2, 3],
    ],
    '답이 3개 안 되는 유형(자기소개)은 빼고, 빠른 순',
  );
  assert.equal(b.latency.fastest, 'experience');
  assert.equal(b.latency.slowest, 'motivation');
  assert.equal(latencyLine(b.latency), '경험 질문은 1초 만에 시작하는데, 지원 동기 질문에서는 평균 4.2초 멈춰요.');

  // 유형이 하나뿐이거나 차이가 1초면 없다
  assert.equal(book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN], { latencySec: 3 })).latency, null);
  const close = book([1, 1, 1, 2, 2, 2].map((sec, i) => sess(ago(6 - i), [at(sec, sec === 1 ? 'experience' : 'motivation')])));
  assert.equal(close.latency, null);
});

test('자주 쓰는 말의 흐름: 앞뒤 기간 모두 답이 3개 넘을 때만, 70%와 130%로 가른다', () => {
  const many = '음 저는 음 기획을 음 맡았어요.';
  const few = '음 저는 기획을 맡았어요.';
  const down = book([...daily([many, many, many], {}, 20), ...daily([few, few, few], {}, 3)]);
  assert.equal(down.words[0].word, '음');
  assert.equal(down.words[0].trend, 'down');
  const up = book([...daily([few, few, few], {}, 20), ...daily([many, many, many], {}, 3)]);
  assert.equal(up.words[0].trend, 'up');
  // 앞 기간에 답이 2개뿐이면 흐름을 말하지 않는다
  const short = book([...daily([many, many], {}, 20), ...daily([few, few, few, few], {}, 4)]);
  assert.equal(short.words[0].trend, undefined);
});

test('문장을 이어 붙이는 말: 형태소가 없어도 낱말로 세고, 형태소가 있으면 형태소로 센다', () => {
  const linked = '그래서 저는 기획을 맡았고 그리고 결과가 좋았어요. 그래서 다음에도 했어요.';
  const b = book(daily([linked, linked, linked, linked, linked]));
  assert.ok(b.linking);
  assert.deepEqual(b.linking.top, [
    { word: '그래서', count: 10 },
    { word: '그리고', count: 5 },
  ]);
  assert.equal(b.linking.longPerAnswer, null, '긴 문장은 형태소가 있어야 센다');
  assert.equal(linkingLine(b.linking), '\'그래서\' 10번, \'그리고\' 5번');

  const morphs: Morph[] = [
    { form: '근데', tag: 'MAJ', sent: 0 },
    { form: '하', tag: 'VV', sent: 0 },
    { form: '고', tag: 'EC', sent: 0 },
    { form: '보', tag: 'VV', sent: 0 },
    { form: '어서', tag: 'EC', sent: 0 },
    { form: '하', tag: 'VV', sent: 0 },
    { form: '는데', tag: 'EC', sent: 0 },
    { form: '끝내', tag: 'VV', sent: 0 },
    { form: '근데', tag: 'MAJ', sent: 1 },
    { form: '좋', tag: 'VA', sent: 1 },
  ];
  const k = book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN], { morphs }));
  assert.ok(k.linking);
  assert.deepEqual(k.linking.top, [{ word: '근데', count: 10 }]);
  assert.equal(k.linking.longPerAnswer, 1);

  // 답마다 두 번이 안 되고 긴 문장도 없으면 칸을 내지 않는다
  assert.equal(book(daily(['그래서 했어요.', PLAIN, PLAIN, PLAIN, PLAIN])).linking, null);
});

test('말이 막힌 곳: 막혀서 다시 말한 횟수와 자주 막힌 말', () => {
  const b = book(daily(['제 제가 기획을 맡았어요. 결과가 좋았어요.', '제 제가 데, 데이터를 봤어요.', PLAIN, '제 제가 끝까지 해냈어요. 결과가 좋았어요.', PLAIN]));
  assert.ok(b.stumbles);
  assert.equal(b.stumbles.count, 4);
  assert.equal(b.stumbles.answers, 3);
  assert.equal(b.stumbles.of, 5);
  assert.deepEqual(b.stumbles.top, [{ word: '제가', count: 3 }]);
  assert.equal(b.stumbles.example, '제 제가 끝까지 해냈어요.');
  // 두 번뿐이면 없다
  assert.equal(book(daily(['제 제가 끝까지 해냈어요. 결과가 좋았어요.', '제 제가 끝까지 해냈어요. 결과가 좋았어요.', PLAIN, PLAIN, PLAIN])).stumbles, null);
});

test('예전 기록의 빈 값과 앞으로 날짜의 기록이 숫자를 망가뜨리지 않는다', () => {
  const sessions = daily([HEDGY, HEDGY, HEDGY, HEDGY, HEDGY]);
  // 형태소 칸은 있는데 값이 빠진 예전 기록
  for (const s of sessions) for (const a of s.answers) (a.metrics as { language?: unknown }).language = { conjunctions: [{ word: '그래서', count: Number.NaN }] };
  const b = book(sessions, { letters: [LETTER] });
  assert.ok(b.endings);
  assert.ok(Number.isFinite(b.endings.spokenPerAnswer) && Number.isFinite(b.endings.spokenPerSentence));
  assert.ok(!endingsLine(b.endings).includes('NaN'));
  assert.equal(b.linking, null);
  // 내일 날짜의 기록은 넣지 않는다
  const future = book([...daily([PLAIN, PLAIN, PLAIN, PLAIN]), sess(new Date(2026, 10, 26, 21, 0).toISOString(), [ans(PLAIN)])]);
  assert.equal(future.counts.spoken, 4);
});

test('머리 한 줄과 고치러 갈 습관: 첫마디, 자주 쓰는 말, 말끝, 시작 시간 순서로 고른다', () => {
  const wordy = book(daily(['음 저는 음 기획을 맡았어요.', '음 저는 기획을 맡았어요 음.', '저는 음 기획을 맡았어요.', PLAIN, PLAIN]));
  assert.equal(wordy.opener, null);
  assert.equal(habitHeadline(wordy), '1주 동안 \'음\'을 5번 쓰셨어요.');
  assert.deepEqual(wordy.focus, { key: 'speech:filler', label: '"음", "어" 같은 말버릇' });

  const hedgy = book(daily([HEDGY, HEDGY, HEDGY, HEDGY, HEDGY]), { letters: [LETTER] });
  assert.equal(habitHeadline(hedgy), endingsLine(hedgy.endings!));
  assert.equal(hedgy.focus?.key, 'speech:hedge');

  const quiet = book(daily([PLAIN, PLAIN, PLAIN, PLAIN, PLAIN]));
  assert.equal(habitHeadline(quiet), null);
  assert.equal(quiet.focus, null);
});

test('김지원 시연 기록: 화면 칸이 나오고 화면 문장이 센 값과 맞는다', async () => {
  // 시연 기록은 날짜를 오늘에서 세서 만든다 (apps/web/src/persona). 요일에 따라 가장 오래된 연습이 기간 밖으로 나갈 수 있어 개수는 센 값으로 비교한다
  // 웹 앱 파일이라 core 타입 검사에는 넣지 않는다 (경로를 글자로 넘겨 tsc가 따라가지 않게)
  const seedPath = '../../../apps/web/src/persona/seed.ts';
  const { buildPersona } = (await import(seedPath)) as { buildPersona: (now: Date) => { kv: Record<string, unknown> } };
  const { goalLetterText } = await import('../src/form.ts');
  const now = new Date();
  const { kv } = buildPersona(now);
  const goals = kv['cc.goals.v1'] as (Parameters<typeof goalLetterText>[0] & { company: string })[];
  const profile = kv['cc.profile.v1'] as { pastLetters?: { company: string; text: string }[] };
  const letters = [...goals.map((g) => ({ text: goalLetterText(g), label: `${g.company} 자소서` })), ...(profile.pastLetters ?? []).map((l) => ({ text: l.text, label: `${l.company} 자소서` }))].filter((l) => l.text.trim());
  const b = habitBook({ sessions: kv['cc.sessions.v1'] as InterviewSession[], letters, now });
  assert.equal(b.ready, true);
  assert.equal(b.range.weeks, 3);
  assert.deepEqual(b.words.map((w) => w.word), ['음', '어']);
  assert.equal(b.words[0].trend, 'down', '김지원은 갈수록 "음"이 줄어든다');
  assert.ok(b.opener && b.endings && b.latency && b.stumbles);
  assert.equal(habitHeadline(b), `답 ${b.opener.of}개 중 ${b.opener.answers}개를 '음'으로 시작해요.`);
  assert.equal(latencyLine(b.latency), '자기소개 질문은 0.9초 만에 시작하는데, 지원 동기 질문에서는 평균 4.3초 멈춰요.');
  assert.match(endingsLine(b.endings), /^글에서는 딱 잘라 쓰셨는데, 말할 때는 답마다 '것 같아요'가 (?:1번씩|평균 1\.\d번씩) 붙었어요\.$/);
  assert.equal(b.endings.writtenPerSentence, 0, '자소서에는 흐린 말끝이 없다');
  assert.equal(b.focus?.key, 'speech:filler');
});
