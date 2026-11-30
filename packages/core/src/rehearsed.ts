import type { PauseSpan, TimedSegment } from './types.ts';
import { countSyllables, spokenSyllables } from './speech.ts';

/**
 * 외운 답 짚기. 여러 답에 글자 그대로 되풀이된 문장을 찾고,
 * 말로 한 답이면 그 부분만 말이 빨라지고 끊김이 사라졌는지 잰다.
 * 외운 티인지 아닌지 판단은 AI가 하고, 여기서는 찾고 재기만 한다.
 */

export interface RepeatedPhrase {
  /** 되풀이된 말 (첫 답에 나온 모양, 문장부호는 뺌) */
  phrase: string;
  /** 이 말이 나온 답 번호 (오름차순) */
  answers: number[];
}

const MIN_WORDS = 4;
const MAX_WORDS = 16;
// "할 수 있는 일을"처럼 누구나 쓰는 짧은 말은 빼려고 음절 수도 본다
const MIN_SYLLABLES = 12;

function wordsOf(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => w.replace(/[.,!?…~"'“”‘’()[\]<>「」『』]/g, '').trim())
    .filter(Boolean);
}

/**
 * 두 개 넘는 답에 낱말 그대로(4낱말, 12음절 이상) 되풀이된 말.
 * 긴 말 안에 든 짧은 말은 더 많은 답에 나왔을 때만 따로 남긴다.
 */
export function repeatedPhrases(answers: { n: number; text: string }[], max = 3): RepeatedPhrase[] {
  const seen = new Map<string, Set<number>>();
  for (const a of answers) {
    const ws = wordsOf(a.text);
    for (let len = MIN_WORDS; len <= MAX_WORDS; len++) {
      for (let i = 0; i + len <= ws.length; i++) {
        const gram = ws.slice(i, i + len).join(' ');
        const set = seen.get(gram) ?? new Set<number>();
        set.add(a.n);
        seen.set(gram, set);
      }
    }
  }
  const candidates = [...seen]
    .filter(([gram, set]) => set.size >= 2 && countSyllables(gram) >= MIN_SYLLABLES)
    .map(([phrase, set]) => ({ phrase, answers: [...set].sort((x, y) => x - y) }))
    .sort((x, y) => y.phrase.split(' ').length - x.phrase.split(' ').length);
  const kept: RepeatedPhrase[] = [];
  // 한 번이라도 남겼던 말. 뺀 긴 말 안의 다른 조각이 다시 올라오지 않게 그대로 둔다
  const covering: RepeatedPhrase[] = [];
  for (const c of candidates) {
    const outer = covering.filter((k) => ` ${k.phrase} `.includes(` ${c.phrase} `));
    if (outer.some((k) => c.answers.length <= k.answers.length)) continue;
    // 더 짧은 말이 더 많은 답에 나왔으면 그쪽을 남기고, 겹치는 긴 말은 뺀다
    for (const k of outer) if (kept.includes(k)) kept.splice(kept.indexOf(k), 1);
    kept.push(c);
    covering.push(c);
  }
  return kept.sort((x, y) => y.answers.length - x.answers.length || y.phrase.length - x.phrase.length).slice(0, max);
}

/** 말로 한 답에서 한 구간과 나머지의 말속도(분당 음절)와 끊김 */
export interface StretchPace {
  /** 그 구간의 받아 적힌 말 */
  text: string;
  startSec: number;
  endSec: number;
  paceInside: number;
  paceElsewhere: number;
  pausesInside: number;
  pausesElsewhere: number;
  /** 그 구간만 눈에 띄게 빨라지고(1.2배 넘게) 끊김이 없어졌는지 */
  smoother: boolean;
}

const squash = (s: string) => s.replace(/[\s.,!?…~"'“”‘’()[\]]/g, '');

function paceOf(syllables: number, ms: number, silentMs: number): number {
  const speaking = Math.max(ms - silentMs, ms * 0.4);
  return speaking > 0 ? Math.round(syllables / (speaking / 60000)) : 0;
}

function measure(segments: TimedSegment[], pauses: PauseSpan[], s: number, e: number): StretchPace | null {
  const first = segments[0];
  const last = segments[segments.length - 1];
  const startMs = segments[s].startMs;
  const endMs = segments[e].endMs;
  const spanMs = endMs - startMs;
  const totalMs = last.endMs - first.startMs;
  const restMs = totalMs - spanMs;
  if (spanMs < 1500 || restMs < 3000) return null;
  const inSpan = (p: PauseSpan) => p.startMs >= startMs && p.startMs < endMs;
  const realPauses = pauses.filter((p) => p.startMs > first.startMs && p.startMs < last.endMs);
  const inside = realPauses.filter(inSpan);
  const outside = realPauses.filter((p) => !inSpan(p));
  const sylInside = segments.slice(s, e + 1).reduce((n, x) => n + spokenSyllables(x.text), 0);
  const sylAll = segments.reduce((n, x) => n + spokenSyllables(x.text), 0);
  const paceInside = paceOf(sylInside, spanMs, inside.reduce((n, p) => n + p.durationMs, 0));
  const paceElsewhere = paceOf(sylAll - sylInside, restMs, outside.reduce((n, p) => n + p.durationMs, 0));
  if (!paceElsewhere) return null;
  return {
    text: segments
      .slice(s, e + 1)
      .map((x) => x.text.trim())
      .join(' '),
    startSec: Math.round((startMs - first.startMs) / 1000),
    endSec: Math.round((endMs - first.startMs) / 1000),
    paceInside,
    paceElsewhere,
    pausesInside: inside.length,
    pausesElsewhere: outside.length,
    smoother: paceInside >= paceElsewhere * 1.2 && inside.length === 0 && outside.length > 0,
  };
}

/** 되풀이된 말이 이 답의 어느 구간에서 나왔는지 찾아 그 구간과 나머지를 비교한다. 시간 정보가 없거나 못 찾으면 null */
export function phraseStretch(segments: TimedSegment[] | undefined, pauses: PauseSpan[] | undefined, phrase: string): StretchPace | null {
  if (!segments?.length || segments.length < 2) return null;
  const target = squash(phrase);
  if (!target) return null;
  let joined = '';
  const owner: number[] = [];
  segments.forEach((seg, i) => {
    const t = squash(seg.text);
    joined += t;
    for (let k = 0; k < t.length; k++) owner.push(i);
  });
  const at = joined.indexOf(target);
  if (at < 0) return null;
  return measure(segments, pauses ?? [], owner[at], owner[at + target.length - 1]);
}

/**
 * 되풀이와 상관없이, 한 답 안에서 6초 넘게 끊김 없이 다른 곳보다 확 빨라진 구간 하나.
 * 외운 문장을 읽듯 말하는 곳을 찾는 데 쓴다. 없으면 null
 */
export function smoothestStretch(segments: TimedSegment[] | undefined, pauses: PauseSpan[] | undefined): StretchPace | null {
  if (!segments || segments.length < 3) return null;
  let best: StretchPace | null = null;
  for (let s = 0; s < segments.length; s++) {
    for (let e = s; e < segments.length; e++) {
      if (segments[e].endMs - segments[s].startMs < 6000) continue;
      const m = measure(segments, pauses ?? [], s, e);
      if (m?.smoother && (!best || m.paceInside / m.paceElsewhere > best.paceInside / best.paceElsewhere)) best = m;
      break; // 시작점마다 6초를 처음 넘는 구간 하나만 본다
    }
  }
  return best && best.paceInside >= best.paceElsewhere * 1.3 ? best : null;
}

export interface RehearsedAnswer {
  n: number;
  text: string;
  typed?: boolean;
  segments?: TimedSegment[];
  pauses?: PauseSpan[];
}

export interface RehearsedFinding {
  phrase: string;
  answers: number[];
  /** 말로 한 답에서 그 말이 나온 구간을 잰 것 (시간 정보가 있는 답만) */
  stretches: (StretchPace & { n: number })[];
}

/** 프롬프트에 넘길 외운 티 측정: 되풀이된 말과, 말로 한 답이면 그 구간의 말속도와 끊김 */
export function rehearsedFindings(answers: RehearsedAnswer[], max = 3): RehearsedFinding[] {
  return repeatedPhrases(answers, max).map((r) => ({
    ...r,
    stretches: r.answers.flatMap((n) => {
      const a = answers.find((x) => x.n === n);
      const m = a && !a.typed ? phraseStretch(a.segments, a.pauses, r.phrase) : null;
      return m ? [{ ...m, n }] : [];
    }),
  }));
}
