import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryChangedLines, retryScene, spokenSentences, retryWeakLines, type AnswerRecord } from '../src/index.ts';

const q = { id: 'q1', text: '갈등을 해결한 경험을 말해 주세요', category: 'experience', intent: '', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: false, basis: null, askedBy: null };

const spoken = (transcript: string, m: { fillers?: { word: string; count: number }[]; delivery?: number; pauses?: number; sec?: number; over?: boolean } = {}, content?: number, extra: Partial<AnswerRecord> = {}): AnswerRecord =>
  ({
    questionId: 'q1',
    question: q,
    transcript,
    rawTranscript: transcript,
    segments: [],
    pauses: [],
    durationMs: (m.sec ?? 60) * 1000,
    metrics: {
      measured: true,
      wordsMeasured: true,
      fillers: m.fillers ?? [],
      fillerTotal: (m.fillers ?? []).reduce((s, f) => s + f.count, 0),
      deliveryScore: m.delivery ?? 70,
      longPauses: m.pauses ?? 0,
      timeStatus: m.over ? 'over' : 'ok',
      durationSec: m.sec ?? 60,
    },
    ...(content === undefined ? {} : { feedback: { contentScore: content, fitScore: content, deliveryScore: 70, awkwardExpressions: [], improvements: [] } }),
    ...extra,
  }) as unknown as AnswerRecord;

const typed = (transcript: string, content?: number): AnswerRecord => ({ ...spoken(transcript, {}, content), typed: true }) as AnswerRecord;

test('retryScene: 말버릇 7번에서 2번, 내용 62점에서 78점이면 더 많이 나아진 말버릇이 가장 좋아진 것', () => {
  const s = retryScene(spoken('음 저는 음 팀에서 일했어요', { fillers: [{ word: '음', count: 7 }], delivery: 60 }, 62), spoken('저는 팀에서 일정을 맞췄어요', { fillers: [{ word: '음', count: 2 }], delivery: 66 }, 78));
  assert.equal(s.mood, 'up');
  assert.equal(s.best?.key, 'fillers');
  assert.equal(s.best?.text, '말버릇이 7번에서 2번으로 줄었어요');
  const content = s.stats.find((x) => x.key === 'content')!;
  assert.equal(content.better, true);
  assert.equal(content.text, '내용 점수가 62점에서 78점으로 올랐어요');
});

test('retryScene: 나아진 항목이 없으면 축하할 것도 없다', () => {
  const same = retryScene(spoken('같은 답이에요', { delivery: 70 }, 70), spoken('같은 답이에요', { delivery: 70 }, 70));
  assert.equal(same.best, null);
  assert.equal(same.mood, 'same');
  const down = retryScene(spoken('첫 답', { delivery: 75 }, 80), spoken('다시 답', { delivery: 60 }, 65));
  assert.equal(down.best, null);
  assert.equal(down.mood, 'down');
});

test('retryScene: 나아진 것과 나빠진 것이 섞이면 좋아진 하나만 짚는다', () => {
  const s = retryScene(spoken('a', { delivery: 75 }, 60), spoken('b', { delivery: 70 }, 72));
  assert.equal(s.best?.key, 'content');
  assert.equal(s.mood, 'up');
  assert.equal(s.stats.find((x) => x.key === 'delivery')?.better, false);
});

test('retryScene: 글과 말을 섞어 답했으면 말하기 지표는 견주지 않는다', () => {
  const s = retryScene(typed('저는 팀장이었어요', 60), spoken('저는 팀장이었어요', { fillers: [{ word: '음', count: 1 }] }, 70));
  assert.deepEqual(s.stats.map((x) => x.key), ['content']);
});

test('retryScene: 평가가 틀렸다고 표시한 답은 내용 점수를 견주지 않는다', () => {
  const s = retryScene(spoken('a', {}, 50, { feedbackDisputed: '2026-11-01' }), spoken('b', {}, 80));
  assert.equal(s.stats.some((x) => x.key === 'content'), false);
});

test('retryScene: 시간을 넘겼다가 안에 끝냈으면 나아진 것', () => {
  const s = retryScene(spoken('a', { sec: 140, over: true }), spoken('b', { sec: 85 }));
  const t = s.stats.find((x) => x.key === 'time')!;
  assert.equal(t.better, true);
  assert.equal(t.text, '140초 걸리던 답을 85초 안에 끝냈어요');
});

test('retryScene: 글로 답한 것끼리는 흐린 말끝과 결과 문장을 견준다', () => {
  const s = retryScene(typed('잘한 것 같아요. 아마 도움이 됐을 거예요'), typed('일정을 맞췄어요. 그 결과 출시를 2주 앞당겼어요'));
  assert.equal(s.stats.find((x) => x.key === 'hedges')?.better, true);
  assert.equal(s.stats.find((x) => x.key === 'result')?.better, true);
});

test('spokenSentences: 마침표가 없어도 말끝에서 나눈다', () => {
  assert.deepEqual(
    spokenSentences('저는 기획을 맡았습니다 그래서 일정을 다시 짰어요. 결과가 좋았어요').map((x) => x.text),
    ['저는 기획을 맡았습니다', '그래서 일정을 다시 짰어요.', '결과가 좋았어요'],
  );
});

test('retryWeakLines: 말버릇과 고쳐 말할 표현이 든 문장을 짚고 그 말을 칠한다', () => {
  const a = spoken('음 저는 그냥 열심히 했어요. 팀원과 회의를 했어요. 음 뭔가 잘 된 것 같아요', { fillers: [{ word: '음', count: 2 }] }, 50);
  a.feedback!.awkwardExpressions = [{ original: '그냥 열심히', suggestion: '매일 두 번 점검', reason: '' }] as never;
  const lines = retryWeakLines(a);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].note, '"매일 두 번 점검"처럼 말하면 좋아요');
  assert.deepEqual(lines[0].parts.filter((p) => p.mark).map((p) => p.text), ['음', '그냥 열심히']);
  assert.equal(lines[1].note, '말버릇 1번');
});

test('retryChangedLines: 새로 넣은 말이 많은 문장만 고르고 새 말을 칠한다', () => {
  const before = spoken('저는 기획을 맡았어요. 일정이 밀렸어요.');
  const after = spoken('저는 기획을 맡았어요. 일정이 밀려서 매주 점검 회의를 만들었고 출시를 2주 앞당겼어요.');
  const lines = retryChangedLines(before, after);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].note, '숫자를 넣었어요');
  assert.ok(lines[0].parts.some((p) => p.mark && p.text.includes('2주')));
  assert.equal(retryChangedLines(before, before).length, 0);
});
