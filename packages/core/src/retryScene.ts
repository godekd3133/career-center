import { answerDiff } from './answer-diff.ts';
import { deliveryCounts, fillersCount, markWritingHabits, writingHabits } from './speech.ts';
import type { AnswerRecord } from './types.ts';
import { meaningfulScoreChange } from './journey.ts';

/**
 * 같은 질문에 다시 답한 장면 (결과 화면 맨 위, 지난번 답과 견주는 문항 카드).
 * 잰 값만 숫자로 견주고, 실제로 나아진 항목만 "좋아졌다"로 본다. 화면은 이 결과만 그린다.
 */

export type RetryStatKey = 'content' | 'delivery' | 'fillers' | 'pauses' | 'time' | 'writtenFillers' | 'hedges' | 'result';

export interface RetryStat {
  key: RetryStatKey;
  label: string;
  before: number;
  after: number;
  /** 숫자 뒤에 붙는 말. 결과 문장처럼 있고 없음만 보는 항목은 null */
  unit: '점' | '번' | '초' | null;
  /** 막대 길이의 끝 (점수는 100, 횟수는 둘 중 큰 값) */
  max: number;
  /** 나아졌으면 true, 나빠졌으면 false, 같으면 null */
  better: boolean | null;
  /** 얼마나 나아졌는지 0~1. 나빠졌으면 음수. 가장 좋아진 하나를 고를 때 쓴다 */
  gain: number;
  /** 한 줄 설명. 예: 말버릇이 7번에서 2번으로 줄었어요 */
  text: string;
}

export interface RetryLinePart {
  text: string;
  mark: boolean;
}

export interface RetryLine {
  parts: RetryLinePart[];
  /** 이 문장을 짚은 까닭 (짧게) */
  note: string;
}

export interface RetryScene {
  stats: RetryStat[];
  /** 가장 좋아진 하나. 나아진 항목이 없으면 null */
  best: RetryStat | null;
  /** 좋아졌으면 up, 비슷하면 same, 나빠졌으면 down */
  mood: 'up' | 'same' | 'down';
  /** 첫 답에서 약했던 문장 (최대 2개) */
  weakLines: RetryLine[];
  /** 다시 답에서 새로 바꾼 문장 (최대 2개) */
  changedLines: RetryLine[];
}

const josa = (word: string, withBatchim: string, without: string) => {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return without;
  return (c - 0xac00) % 28 ? withBatchim : without;
};

function scoreStat(key: RetryStatKey, label: string, before: number, after: number): RetryStat {
  // AI가 매긴 내용 점수는 같은 답도 매번 조금씩 달라져서 8점 아래 차이는 좋아졌다, 나빠졌다로 칠하지 않는다
  const d = key === 'content' ? meaningfulScoreChange(before, after) : after - before || null;
  const better = d === null ? null : d > 0;
  const subj = `${label}${josa(label, '이', '가')}`;
  return {
    key,
    label,
    before,
    after,
    unit: '점',
    max: 100,
    better,
    // 25점 오르면 가득 찬 것으로 본다 (말버릇 7번에서 2번이 내용 16점 오름보다 크게 보이게)
    gain: Math.max(-1, Math.min(1, (after - before) / 25)),
    text: better === null ? (after === before ? `${subj} 그대로 ${after}점이에요` : `${subj} ${before}점에서 ${after}점으로 비슷해요`) : `${subj} ${before}점에서 ${after}점으로 ${better ? '올랐어요' : '내려갔어요'}`,
  };
}

function countStat(key: RetryStatKey, label: string, before: number, after: number): RetryStat {
  const better = after === before ? null : after < before;
  const subj = `${label}${josa(label, '이', '가')}`;
  return {
    key,
    label,
    before,
    after,
    unit: '번',
    max: Math.max(before, after, 1),
    better,
    gain: before === after ? 0 : after < before ? (before - after) / before : -Math.min(1, (after - before) / Math.max(before, 1)),
    text: better === null ? `${subj} 그대로 ${after}번이에요` : `${subj} ${before}번에서 ${after}번으로 ${better ? '줄었어요' : '늘었어요'}`,
  };
}

/** 둘을 견줘 잴 수 있는 항목만 고른다. 말로 답한 것끼리는 말하기 지표, 글로 답한 것끼리는 글 습관, 내용 점수는 둘 다 평가받았을 때 */
export function retryStats(before: AnswerRecord, after: AnswerRecord): RetryStat[] {
  const out: RetryStat[] = [];
  if (before.feedback && after.feedback && !before.feedbackDisputed && !after.feedbackDisputed) out.push(scoreStat('content', '내용 점수', before.feedback.contentScore, after.feedback.contentScore));
  if (fillersCount(before) && fillersCount(after)) out.push(countStat('fillers', '말버릇', before.metrics.fillerTotal, after.metrics.fillerTotal));
  if (deliveryCounts(before) && deliveryCounts(after)) {
    out.push(scoreStat('delivery', '전달력', before.metrics.deliveryScore, after.metrics.deliveryScore));
    // 말 막힘과 되풀이를 빼고 잰 답은 끊김을 세지 않아 견주지 않는다
    if (!before.metrics.fluencyExempt && !after.metrics.fluencyExempt && (before.metrics.longPauses || after.metrics.longPauses)) out.push(countStat('pauses', '끊김', before.metrics.longPauses, after.metrics.longPauses));
    // 짧다고 좋은 답은 아니라서, 시간을 넘겼다가 안에 끝냈을 때(또는 그 반대)만 견준다
    const overB = before.metrics.timeStatus === 'over';
    const overA = after.metrics.timeStatus === 'over';
    if (overB !== overA) {
      const b = before.metrics.durationSec;
      const a = after.metrics.durationSec;
      out.push({
        key: 'time',
        label: '걸린 시간',
        before: b,
        after: a,
        unit: '초',
        max: Math.max(b, a, 1),
        better: overB,
        gain: overB ? 0.5 : -0.5,
        text: overB ? `${b}초 걸리던 답을 ${a}초 안에 끝냈어요` : `${a}초 걸려서 시간을 넘겼어요`,
      });
    }
  }
  if (before.typed && after.typed) {
    const b = writingHabits(before.transcript);
    const a = writingHabits(after.transcript);
    if (b.fillerTotal || a.fillerTotal) out.push(countStat('writtenFillers', '군말', b.fillerTotal, a.fillerTotal));
    if (b.hedgeCount || a.hedgeCount) out.push(countStat('hedges', '흐린 말끝', b.hedgeCount, a.hedgeCount));
    if (b.hasResult !== a.hasResult) {
      out.push({
        key: 'result',
        label: '결과 문장',
        before: b.hasResult ? 1 : 0,
        after: a.hasResult ? 1 : 0,
        unit: null,
        max: 1,
        better: a.hasResult,
        gain: a.hasResult ? 0.5 : -0.5,
        text: a.hasResult ? '이번엔 결과를 말한 문장이 생겼어요' : '첫 답에 있던 결과 문장이 빠졌어요',
      });
    }
  }
  return out;
}

/** 문장 단위로 나눈다. 받아쓰기에는 마침표가 없을 때가 많아 "~니다", "~어요" 같은 말끝에서도 끊는다 */
export function spokenSentences(text: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  const re = /[^.!?…\n]*?(?:[.!?…]+|(?:니다|어요|아요|에요|예요|해요|했죠|었죠|지요|거든요)(?=\s)|\n|$)/g;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    const lead = m[0].length - m[0].trimStart().length;
    const t = m[0].trim();
    if (t) out.push({ text: t, start: m.index! + lead });
  }
  return out;
}

/** 문장 안에서 표시할 말들을 칠한 조각으로 */
function markParts(sentence: string, words: string[]): RetryLinePart[] {
  const hits: { s: number; e: number }[] = [];
  for (const w of words) {
    if (!w) continue;
    let i = sentence.indexOf(w);
    while (i >= 0) {
      hits.push({ s: i, e: i + w.length });
      i = sentence.indexOf(w, i + w.length);
    }
  }
  hits.sort((a, b) => a.s - b.s);
  const parts: RetryLinePart[] = [];
  let at = 0;
  for (const h of hits) {
    if (h.s < at) continue;
    if (h.s > at) parts.push({ text: sentence.slice(at, h.s), mark: false });
    parts.push({ text: sentence.slice(h.s, h.e), mark: true });
    at = h.e;
  }
  if (at < sentence.length) parts.push({ text: sentence.slice(at), mark: false });
  return parts;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 첫 답에서 약했던 문장: 고쳐 말하라고 짚힌 표현, 말버릇, 흐린 말끝이 든 문장 */
export function retryWeakLines(a: AnswerRecord, limit = 2): RetryLine[] {
  const text = a.transcript.trim();
  if (!text) return [];
  const awkward = (a.feedbackDisputed ? [] : (a.feedback?.awkwardExpressions ?? [])).filter((x) => x.original?.trim() && text.includes(x.original.trim()));
  const spokenFillers = fillersCount(a) ? a.metrics.fillers.map((f) => f.word) : [];
  const written = a.typed ? markWritingHabits(text).filter((s) => s.kind) : [];
  const scored = spokenSentences(text).map((s, i) => {
    const marks: string[] = [];
    let score = 0;
    let note = '';
    for (const x of awkward) {
      if (!s.text.includes(x.original.trim())) continue;
      marks.push(x.original.trim());
      score += 3;
      if (!note) note = x.suggestion ? `"${x.suggestion}"처럼 말하면 좋아요` : '고쳐 말하면 좋은 표현이에요';
    }
    let fillerHits = 0;
    for (const w of spokenFillers) {
      const re = new RegExp(`(?<=^|[\\s,.])${escapeRe(w)}(?=$|[\\s,.…!?])`, 'g');
      const n = s.text.match(re)?.length ?? 0;
      if (n) {
        marks.push(w);
        fillerHits += n;
      }
    }
    let hedges = 0;
    for (const h of written) {
      if (!s.text.includes(h.text)) continue;
      marks.push(h.text);
      if (h.kind === 'hedge') hedges += 1;
      else fillerHits += 1;
    }
    score += fillerHits + hedges;
    if (!note && fillerHits) note = `말버릇 ${fillerHits}번`;
    if (!note && hedges) note = '말끝이 흐려요';
    return { i, s, marks, score, note };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i)
    .map((x) => ({ parts: markParts(x.s.text, x.marks), note: x.note }));
}

/** 다시 답에서 새로 넣은 말이 많은 문장. 새로 넣은 말만 칠한다 */
export function retryChangedLines(before: AnswerRecord, after: AnswerRecord, limit = 2): RetryLine[] {
  if (!before.transcript.trim() || !after.transcript.trim()) return [];
  const diff = answerDiff(before.transcript, after.transcript);
  // 다시 답한 글(같은 말과 새 말)을 이어 붙이며 새 말의 자리를 기록한다
  let text = '';
  const added: { s: number; e: number }[] = [];
  for (const p of diff.parts) {
    if (p.kind === 'removed') continue;
    if (p.kind === 'added') added.push({ s: text.length, e: text.length + p.text.length });
    text += p.text;
  }
  if (!added.length) return [];
  const scored = spokenSentences(text).map((s, i) => {
    const end = s.start + s.text.length;
    const parts: RetryLinePart[] = [];
    let at = s.start;
    let n = 0;
    for (const r of added) {
      const a = Math.max(r.s, s.start);
      const b = Math.min(r.e, end);
      if (a >= b) continue;
      if (a > at) parts.push({ text: text.slice(at, a), mark: false });
      parts.push({ text: text.slice(a, b), mark: true });
      n += text.slice(a, b).replace(/\s/g, '').length;
      at = b;
    }
    if (at < end) parts.push({ text: text.slice(at, end), mark: false });
    const len = s.text.replace(/\s/g, '').length || 1;
    const newText = parts.filter((p) => p.mark).map((p) => p.text).join(' ');
    return { i, parts, n, ratio: n / len, note: /\d/.test(newText) ? '숫자를 넣었어요' : n / len > 0.8 ? '새로 넣은 문장' : '바꿔 말한 곳' };
  });
  return scored
    .filter((x) => x.n >= 4 && x.ratio >= 0.3)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i)
    .map((x) => ({ parts: x.parts, note: x.note }));
}

export function retryScene(before: AnswerRecord, after: AnswerRecord): RetryScene {
  const stats = retryStats(before, after);
  const ups = stats.filter((s) => s.better === true);
  const downs = stats.filter((s) => s.better === false);
  // 가장 많이 나아진 하나. 같으면 내용 점수부터 (앞에 둔 순서)
  const best = ups.reduce<RetryStat | null>((m, s) => (!m || s.gain > m.gain ? s : m), null);
  const mood = ups.length && ups.length >= downs.length ? 'up' : downs.length && !ups.length ? 'down' : 'same';
  return { stats, best, mood, weakLines: retryWeakLines(before), changedLines: retryChangedLines(before, after) };
}
