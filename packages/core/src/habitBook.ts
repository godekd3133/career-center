import { localDay } from './date.ts';
import { analyzeLanguage, type Morph } from './language.ts';
import type { QuestionCategory } from './schemas.ts';
import { RESULT_CUE } from './speech.ts';
import { conjunctionsIn, countSentences, countSpokenHedges, dominantHedge, habitWordsIn, markHabits, openerOf, sentenceAround, sentencesOf, stumblesIn } from './speechHabits.ts';
import type { AnswerRecord, InterviewSession } from './types.ts';

/**
 * 내 말버릇: 몇 주 동안 쌓인 말로 한 답을 모아, 내가 반복하는 말과 말하는 습관을 센다.
 * - AI를 부르지 않고 저장된 답 기록만 읽는다. 측정하지 않은 것은 말하지 않는다 (growth.ts와 같은 원칙)
 * - 말버릇 낱말과 첫마디, 말이 막힌 곳은 말한 그대로 받아 적은 답(wordsMeasured)에서만 센다.
 *   브라우저 받아쓰기는 "음", "어"를 지우고 더듬은 말을 합쳐 버린다
 * - 원문은 speechHabits.ts가 다시 읽는다. 답마다 잰 말하기 분석(speech.ts)과 점수는 건드리지 않는다
 * - 조건이 안 되는 칸은 null(또는 빈 목록)로 돌려준다. 화면은 그 칸을 통째로 숨긴다
 */

export type HabitTrend = 'down' | 'up' | 'same';

export interface HabitWord {
  word: string;
  /** 기간 안 전체 횟수 */
  count: number;
  /** 이 말이 나온 답변 수 / 센 답변 수 */
  answers: number;
  of: number;
  /** 기간 앞 절반과 뒤 절반의 답변당 횟수. 양쪽 다 답변이 3개 이상일 때만 */
  trend?: HabitTrend;
  /** 내 답에서 그 말이 든 문장 하나 (가장 최근 것) */
  example: string;
}

export interface HabitOpener {
  word: string;
  /** 이 말로 시작한 답변 수 / 센 답변 수 */
  answers: number;
  of: number;
  /** 센 답변마다 이 말로 시작했는지 (오래된 것부터). 화면의 점 */
  dots: boolean[];
}

export interface HabitEndings {
  /** 말: 답변당 흐린 말끝 수, 문장당 비율 */
  spokenPerAnswer: number;
  spokenPerSentence: number;
  /** 글: 자소서 문장당 비율 */
  writtenPerSentence: number;
  /** 말할 때 가장 많이 붙인 흐린 말끝 ("것 같아요") */
  phrase: string;
  /** 자소서에서 딱 잘라 쓴 내 문장 하나 (결과를 말한 문장 중 흐린 말끝 없는 것) */
  writtenExample: { text: string; label: string };
  /** 내 답에서 흐린 말끝이 붙은 문장 하나 (가장 최근 것) */
  spokenExample: string;
}

export interface HabitLatency {
  /** 유형마다 평균 초, 빠른 순. 답변 3개 이상인 유형만 */
  byCategory: { category: QuestionCategory; label: string; avgSec: number; answers: number }[];
  fastest: QuestionCategory;
  slowest: QuestionCategory;
}

export interface HabitLinking {
  /** 가장 많이 쓴 이어 주는 말 2개 */
  top: { word: string; count: number }[];
  /** 이어 주는 말을 센 답변 수 */
  answers: number;
  /** 끝맺지 않고 길게 이어 간 문장이 답변당 몇 개인지. 형태소 분석을 한 답이 5개 안 되면 null */
  longPerAnswer: number | null;
  trend?: HabitTrend;
}

export interface HabitStumbles {
  /** 말이 막혀 되풀이하거나 고쳐 말한 횟수 */
  count: number;
  /** 그런 곳이 있었던 답변 수 / 센 답변 수 */
  answers: number;
  of: number;
  /** 자주 막힌 말 (두 번 이상), 많은 순으로 3개까지 */
  top: { word: string; count: number }[];
  /** 내 답에서 말이 막힌 문장 하나 (가장 최근 것) */
  example: string;
  trend?: HabitTrend;
}

/** 이 화면에서 고치러 갈 습관. 약점 지도의 열쇠와 이름을 그대로 쓴다 (weaknessQuestion) */
export interface HabitFocus {
  key: 'speech:filler' | 'speech:hedge' | 'speech:pause' | 'speech:stutter';
  label: string;
}

export interface HabitBookInput {
  sessions: Pick<InterviewSession, 'createdAt' | 'answers'>[];
  /** 자소서 글 묶음 (목표 자소서 + 예전 자소서). 비어 있으면 말끝 비교를 내지 않는다 */
  letters: { text: string; label: string }[];
  /** 자소서 글 전체의 형태소 (있으면). 없으면 글자로 센다 */
  letterMorphs?: Morph[];
  now?: Date;
  /** 볼 기간(일). 기본 21 */
  days?: number;
}

export interface HabitBook {
  /** 이 화면을 채울 만큼 기록이 있는지 (말로 한 답 5개 이상, 기록이 있는 날 2일 이상) */
  ready: boolean;
  /** 말로 답한 답변 수, 그중 말버릇까지 센 답변 수, 기록이 있는 날 수 */
  counts: { spoken: number; verbatim: number; days: number; unheard: number };
  /** 기간 첫날과 마지막 날, 몇 주인지 (화면의 "최근 3주") */
  range: { from: string; to: string; weeks: number };
  words: HabitWord[];
  opener: HabitOpener | null;
  endings: HabitEndings | null;
  latency: HabitLatency | null;
  linking: HabitLinking | null;
  stumbles: HabitStumbles | null;
  focus: HabitFocus | null;
}

const DEFAULT_DAYS = 21;
/** 화면을 열 기록: 말로 한 답 수와 기록이 있는 날 수 (빈 상태의 점 수도 이것을 쓴다) */
export const HABIT_READY = { spoken: 5, days: 2 } as const;
const READY_SPOKEN = HABIT_READY.spoken;
const READY_DAYS = HABIT_READY.days;
/** 기기 시계가 조금 어긋나도 방금 한 연습은 넣는다 */
const FUTURE_SLACK_MS = 60_000;
/** 자주 쓰는 말: 상위 몇 개, 기간 안 몇 번 이상 */
const TOP_WORDS = 5;
const MIN_WORD_COUNT = 5;
/** 흐름을 말하려면 앞뒤 기간 모두 답이 이만큼 이상 */
const TREND_MIN_ANSWERS = 3;
const TREND_DOWN = 0.7;
const TREND_UP = 1.3;
/** 첫마디: 전체의 30% 이상이고 5번 이상일 때 */
const OPENER_SHARE = 0.3;
const OPENER_MIN = 5;
/** 글과 말: 글이 문장당 0.1 이하, 말이 글의 2배 이상이고 답마다 1번 이상일 때 */
const WRITTEN_MAX = 0.1;
const SPOKEN_RATIO = 2;
const SPOKEN_MIN_PER_ANSWER = 1;
/** 시작하기까지: 유형마다 답 3개 이상, 가장 느린 것과 빠른 것이 2초 이상 차이 날 때 */
const LATENCY_MIN_ANSWERS = 3;
const LATENCY_GAP_SEC = 2;
/** 이어 붙이기: 답 5개 이상, 답마다 이어 주는 말 2개 이상 또는 긴 문장 0.5개 이상 */
const LINKING_MIN_ANSWERS = 5;
const LINKING_MIN_PER_ANSWER = 2;
const LONG_MIN_PER_ANSWER = 0.5;
/** 말이 막힌 곳: 3번 이상, 답 2개 이상 */
const STUMBLE_MIN = 3;
const STUMBLE_MIN_ANSWERS = 2;

const CATEGORY_LABEL: Record<QuestionCategory, string> = {
  intro: '자기소개',
  motivation: '지원 동기',
  experience: '경험',
  technical: '직무 지식',
  culture: '인재상',
  situation: '상황',
  past: '자주 나온',
};

const FOCUS: Record<HabitFocus['key'], string> = {
  'speech:filler': '"음", "어" 같은 말버릇',
  'speech:hedge': '"~것 같습니다" 같은 흐린 말끝',
  'speech:pause': '말이 길게 끊김',
  'speech:stutter': '말이 막혀 되풀이하거나 고쳐 말함',
};

interface Entry {
  at: number;
  a: AnswerRecord;
  /** 말한 그대로 받아 적었는지 */
  verbatim: boolean;
  /** 말버릇을 셀 원문 (중간 결과까지 든 쪽) */
  raw: string;
}

const round = (x: number, digits = 1) => Math.round(x * 10 ** digits) / 10 ** digits;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);

/** 앞 절반과 뒤 절반의 답변당 값으로 흐름을 본다 */
function trendOf(values: { at: number; v: number }[], mid: number): HabitTrend | undefined {
  const front = values.filter((x) => x.at < mid).map((x) => x.v);
  const back = values.filter((x) => x.at >= mid).map((x) => x.v);
  if (front.length < TREND_MIN_ANSWERS || back.length < TREND_MIN_ANSWERS) return undefined;
  const f = avg(front);
  const b = avg(back);
  if (f === 0) return b > 0 ? 'up' : 'same';
  const r = b / f;
  return r <= TREND_DOWN ? 'down' : r >= TREND_UP ? 'up' : 'same';
}

/**
 * 함께 볼 답: 기간 안, 말로 답함, 한국어, 점수를 매길 만큼 말함.
 * unheard: 말로 답했지만 받아 적힌 말이 거의 없어(10음절 아래) 세지 않은 답 수. 화면이 왜 숫자가 안 늘었는지 알려 준다
 */
function entriesOf(input: HabitBookInput, start: number, end: number): { entries: Entry[]; unheard: number } {
  const out: Entry[] = [];
  let unheard = 0;
  const sessions = [...input.sessions].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  for (const s of sessions) {
    const at = Date.parse(s.createdAt);
    if (!(at >= start && at <= end)) continue;
    for (const a of s.answers ?? []) {
      const m = a.metrics;
      if (a.typed || !m || m.lang === 'en') continue;
      if (m.measured === false || !a.transcript?.trim()) {
        unheard += 1;
        continue;
      }
      out.push({ at, a, verbatim: m.wordsMeasured === true, raw: (a.rawTranscript?.length ?? 0) >= a.transcript.length ? a.rawTranscript : a.transcript });
    }
  }
  return { entries: out, unheard };
}

function rangeOf(entries: Entry[], now: Date): HabitBook['range'] {
  if (!entries.length) return { from: localDay(now), to: localDay(now), weeks: 0 };
  const first = new Date(entries[0].at);
  const last = new Date(entries[entries.length - 1].at);
  const days = Math.round((new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime() - new Date(first.getFullYear(), first.getMonth(), first.getDate()).getTime()) / 86_400_000) + 1;
  return { from: localDay(first), to: localDay(last), weeks: Math.max(1, Math.ceil(days / 7)) };
}

function wordsOf(entries: Entry[], mid: number): HabitWord[] {
  const counted = entries.filter((e) => e.verbatim).map((e) => ({ e, hits: habitWordsIn(e.raw) }));
  const totals = new Map<string, { count: number; answers: number; last: Entry }>();
  for (const { e, hits } of counted)
    for (const h of hits) {
      const t = totals.get(h.word) ?? { count: 0, answers: 0, last: e };
      totals.set(h.word, { count: t.count + h.count, answers: t.answers + 1, last: e });
    }
  return [...totals]
    .filter(([, t]) => t.count >= MIN_WORD_COUNT)
    .sort((x, y) => y[1].count - x[1].count || y[1].answers - x[1].answers)
    .slice(0, TOP_WORDS)
    .map(([word, t]) => {
      const mark = markHabits(t.last.raw, { words: [word] });
      const hit = mark.findIndex((span) => span.kind);
      const at = hit >= 0 ? sum(mark.slice(0, hit).map((span) => span.text.length)) : Math.max(0, t.last.raw.indexOf(word));
      const trend = trendOf(counted.map(({ e, hits }) => ({ at: e.at, v: hits.find((h) => h.word === word)?.count ?? 0 })), mid);
      return { word, count: t.count, answers: t.answers, of: counted.length, ...(trend ? { trend } : {}), example: sentenceAround(t.last.raw, at) };
    });
}

function openerOfAll(entries: Entry[]): HabitOpener | null {
  const firsts = entries.filter((e) => e.verbatim).map((e) => openerOf(e.raw));
  const tally = new Map<string, number>();
  for (const w of firsts) if (w) tally.set(w, (tally.get(w) ?? 0) + 1);
  const top = [...tally].sort((x, y) => y[1] - x[1])[0];
  if (!top || top[1] < OPENER_MIN || top[1] / firsts.length < OPENER_SHARE) return null;
  return { word: top[0], answers: top[1], of: firsts.length, dots: firsts.map((w) => w === top[0]) };
}

/** 글의 흐린 말끝 수와 문장 수. 형태소가 있으면 형태소로 센다 */
function writtenOf(letters: HabitBookInput['letters'], morphs: Morph[] | undefined): { hedges: number; sentences: number } {
  if (morphs?.length) {
    const l = analyzeLanguage(morphs);
    return { hedges: l.hedgeCount, sentences: Math.max(1, l.sentences) };
  }
  return { hedges: sum(letters.map((l) => countSpokenHedges(l.text))), sentences: Math.max(1, sum(letters.map((l) => countSentences(l.text)))) };
}

/** 자소서에서 딱 잘라 쓴 문장: 결과를 말한 문장 먼저, 없으면 흐린 말끝이 없는 아무 문장 */
function plainWritten(letters: HabitBookInput['letters']): { text: string; label: string } | null {
  const all = letters.flatMap((l) => sentencesOf(l.text).map((text) => ({ text, label: l.label })));
  const usable = all.filter((s) => s.text.length >= 10 && s.text.length <= 120 && countSpokenHedges(s.text) === 0);
  return usable.find((s) => RESULT_CUE.test(s.text)) ?? usable[0] ?? null;
}

function endingsOf(entries: Entry[], input: HabitBookInput): HabitEndings | null {
  const letters = input.letters.filter((l) => l.text.trim());
  if (!letters.length || !entries.length) return null;
  // 말 쪽: 형태소로 잰 답은 저장된 값을, 아니면 원문을 다시 센다 (받아쓰기에 흔한 "거 같아요"까지)
  // 예전 기록에 값이 비어 있으면(NaN, undefined) 원문을 다시 센다
  const spoken = entries.map(({ a }) => {
    const l = a.metrics.language;
    return {
      hedges: l && Number.isFinite(a.metrics.hedgeCount) ? a.metrics.hedgeCount : countSpokenHedges(a.transcript),
      sentences: Math.max(1, l && Number.isFinite(l.sentences) && l.sentences > 0 ? l.sentences : countSentences(a.transcript)),
    };
  });
  const hedges = sum(spoken.map((s) => s.hedges));
  const spokenPerAnswer = hedges / entries.length;
  const spokenPerSentence = hedges / sum(spoken.map((s) => s.sentences));
  const written = writtenOf(letters, input.letterMorphs);
  const writtenPerSentence = written.hedges / written.sentences;
  if (writtenPerSentence > WRITTEN_MAX || spokenPerAnswer < SPOKEN_MIN_PER_ANSWER || spokenPerSentence <= 0 || spokenPerSentence < writtenPerSentence * SPOKEN_RATIO) return null;
  const writtenExample = plainWritten(letters);
  const last = [...entries].reverse().find((e) => countSpokenHedges(e.a.transcript) > 0);
  const phrase = dominantHedge(entries.map((e) => e.a.transcript));
  if (!writtenExample || !last || !phrase) return null;
  const at = markHabits(last.a.transcript, { hedges: true }).findIndex((s) => s.kind === 'hedge');
  const offset = sum(markHabits(last.a.transcript, { hedges: true }).slice(0, Math.max(0, at)).map((s) => s.text.length));
  return {
    spokenPerAnswer: round(spokenPerAnswer),
    spokenPerSentence: round(spokenPerSentence, 2),
    writtenPerSentence: round(writtenPerSentence, 2),
    phrase,
    writtenExample,
    spokenExample: sentenceAround(last.a.transcript, offset),
  };
}

function latencyOf(entries: Entry[]): HabitLatency | null {
  const byCat = new Map<QuestionCategory, number[]>();
  for (const { a } of entries) {
    const sec = a.metrics.startLatencySec;
    if (a.metrics.driving || !(sec > 0)) continue;
    const c = a.question.category;
    byCat.set(c, [...(byCat.get(c) ?? []), sec]);
  }
  const rows = [...byCat]
    .filter(([, secs]) => secs.length >= LATENCY_MIN_ANSWERS)
    .map(([category, secs]) => ({ category, label: CATEGORY_LABEL[category] ?? category, avgSec: round(avg(secs)), answers: secs.length }))
    .sort((x, y) => x.avgSec - y.avgSec);
  if (rows.length < 2 || rows[rows.length - 1].avgSec - rows[0].avgSec < LATENCY_GAP_SEC) return null;
  return { byCategory: rows, fastest: rows[0].category, slowest: rows[rows.length - 1].category };
}

function linkingOf(entries: Entry[], mid: number): HabitLinking | null {
  if (entries.length < LINKING_MIN_ANSWERS) return null;
  // 형태소로 잰 답은 그 접속부사를, 아니면 원문에서 낱말로 센다 (서버에 형태소 분석기가 없어도 보이게)
  const per = entries.map((e) => {
    const fromMorphs = e.a.metrics.language?.conjunctions;
    return { at: e.at, hits: Array.isArray(fromMorphs) ? fromMorphs.filter((h) => Number.isFinite(h.count)) : conjunctionsIn(e.a.transcript) };
  });
  const totals = new Map<string, number>();
  for (const p of per) for (const h of p.hits) totals.set(h.word, (totals.get(h.word) ?? 0) + h.count);
  const conjPerAnswer = sum([...totals.values()]) / entries.length;
  const withLanguage = entries.filter((e) => Number.isFinite(e.a.metrics.language?.longSentences));
  const longPerAnswer = withLanguage.length >= LINKING_MIN_ANSWERS ? round(sum(withLanguage.map((e) => e.a.metrics.language!.longSentences)) / withLanguage.length) : null;
  if (conjPerAnswer < LINKING_MIN_PER_ANSWER && !(longPerAnswer !== null && longPerAnswer >= LONG_MIN_PER_ANSWER)) return null;
  const top = [...totals].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([word, count]) => ({ word, count }));
  if (!top.length && longPerAnswer === null) return null;
  const trend = trendOf(per.map((p) => ({ at: p.at, v: sum(p.hits.map((h) => h.count)) })), mid);
  return { top, answers: entries.length, longPerAnswer, ...(trend ? { trend } : {}) };
}

function stumblesOf(entries: Entry[], mid: number): HabitStumbles | null {
  const counted = entries.filter((e) => e.verbatim).map((e) => ({ e, s: stumblesIn(e.raw) }));
  const count = sum(counted.map((c) => c.s.length));
  const answers = counted.filter((c) => c.s.length).length;
  if (count < STUMBLE_MIN || answers < STUMBLE_MIN_ANSWERS) return null;
  const tally = new Map<string, number>();
  for (const c of counted) for (const s of c.s) tally.set(s.word, (tally.get(s.word) ?? 0) + 1);
  const top = [...tally]
    .filter(([, n]) => n >= 2)
    .sort((x, y) => y[1] - x[1])
    .slice(0, 3)
    .map(([word, n]) => ({ word, count: n }));
  const last = [...counted].reverse().find((c) => c.s.length)!;
  const trend = trendOf(counted.map((c) => ({ at: c.e.at, v: c.s.length })), mid);
  return { count, answers, of: counted.length, top, example: sentenceAround(last.e.raw, last.s[0].at), ...(trend ? { trend } : {}) };
}

/** 머리 한 줄과 고치러 갈 습관을 고르는 순서: 첫마디, 자주 쓰는 말 1위, 말끝, 시작하기까지, 말이 막힌 곳 */
type Lead = 'opener' | 'word' | 'endings' | 'latency' | 'stumbles';
function leadOf(b: Pick<HabitBook, 'opener' | 'words' | 'endings' | 'latency' | 'stumbles'>): Lead | null {
  if (b.opener) return 'opener';
  if (b.words.length) return 'word';
  if (b.endings) return 'endings';
  if (b.latency) return 'latency';
  if (b.stumbles) return 'stumbles';
  return null;
}
const LEAD_FOCUS: Record<Lead, HabitFocus['key']> = { opener: 'speech:filler', word: 'speech:filler', endings: 'speech:hedge', latency: 'speech:pause', stumbles: 'speech:stutter' };

export function habitBook(input: HabitBookInput): HabitBook {
  const now = input.now ?? new Date();
  const days = input.days ?? DEFAULT_DAYS;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).getTime();
  const mid = start + (now.getTime() - start) / 2;
  const { entries, unheard } = entriesOf(input, start, now.getTime() + FUTURE_SLACK_MS);
  const counts = { spoken: entries.length, verbatim: entries.filter((e) => e.verbatim).length, days: new Set(entries.map((e) => localDay(new Date(e.at)))).size, unheard };
  const range = rangeOf(entries, now);
  const empty = { words: [], opener: null, endings: null, latency: null, linking: null, stumbles: null, focus: null };
  if (counts.spoken < READY_SPOKEN || counts.days < READY_DAYS) return { ready: false, counts, range, ...empty };
  const sections = {
    words: wordsOf(entries, mid),
    opener: openerOfAll(entries),
    endings: endingsOf(entries, input),
    latency: latencyOf(entries),
    linking: linkingOf(entries, mid),
    stumbles: stumblesOf(entries, mid),
  };
  const lead = leadOf(sections);
  const focus = lead ? { key: LEAD_FOCUS[lead], label: FOCUS[LEAD_FOCUS[lead]] } : null;
  return { ready: true, counts, range, ...sections, focus };
}

// ───────── 화면 문장 ─────────
// 숫자는 센 값 그대로, 소수 첫째 자리까지. 사용자를 탓하지 않는다 ("너무 많아요" 대신 "가장 많이 써요")

const lastJong = (word: string) => {
  const c = word.trim().slice(-1);
  return c >= '가' && c <= '힣' ? (c.charCodeAt(0) - 0xac00) % 28 : 0;
};
/** 따옴표로 묶은 말 뒤에 붙일 조사 */
const jo = {
  eul: (w: string) => (lastJong(w) ? '을' : '를'),
  i: (w: string) => (lastJong(w) ? '이' : '가'),
  ieyo: (w: string) => (lastJong(w) ? '이에요' : '예요'),
  ro: (w: string) => (lastJong(w) && lastJong(w) !== 8 ? '으로' : '로'),
};
/** 4.0 → "4", 4.25 → "4.3" */
export const fmtNum = (x: number) => String(round(x));

/** 화면에서 가장 눈에 띄는 한 가지 (햄스터 말풍선). 없으면 null */
export function habitHeadline(b: HabitBook): string | null {
  switch (leadOf(b)) {
    case 'opener': {
      const o = b.opener!;
      const share = o.answers / o.of;
      return share >= 0.45 && share <= 0.55 ? `답 첫마디의 절반이 '${o.word}'${jo.ieyo(o.word)}.` : `답 ${o.of}개 중 ${o.answers}개를 '${o.word}'${jo.ro(o.word)} 시작해요.`;
    }
    case 'word': {
      const w = b.words[0];
      return `${b.range.weeks}주 동안 '${w.word}'${jo.eul(w.word)} ${w.count}번 쓰셨어요.`;
    }
    case 'endings':
      return endingsLine(b.endings!);
    case 'latency':
      return latencyLine(b.latency!);
    case 'stumbles':
      return `말이 막혀 다시 말한 곳이 답 ${b.stumbles!.of}개에서 ${b.stumbles!.count}번 있었어요.`;
    default:
      return null;
  }
}

/** 나 탭 "내 말버릇" 카드의 아래 한 줄 */
export function habitCardLine(b: HabitBook): string {
  if (!b.ready) return '말로 답하면 채워져요';
  const top = b.words[0];
  if (top) return `'${top.word}'${jo.eul(top.word)} 가장 많이 써요`;
  return habitHeadline(b) ?? '말하는 습관을 모아 봤어요';
}

/** 받아 적히지 않아 세지 않은 답이 있으면 알려 줄 한 줄. 없으면 null */
export const unheardLine = (b: HabitBook) =>
  b.counts.unheard > 0 ? `받아 적힌 말이 거의 없어서 세지 않은 답이 ${b.counts.unheard}개 있어요. 마이크 가까이에서 또박또박 답하면 세져요.` : null;

/** 첫마디 칸의 큰 글 앞부분 ("'일단'으로 시작한 답") */
export const openerLabel = (o: HabitOpener) => `'${o.word}'${jo.ro(o.word)} 시작한 답`;

/** 첫마디 칸의 도움말 */
export const openerTip = (o: HabitOpener) => `첫 문장을 미리 정해 두면 '${o.word}' 없이 시작할 수 있어요.`;

/** 글과 말 칸의 비교 한 줄 */
export function endingsLine(e: HabitEndings): string {
  const n = e.spokenPerAnswer;
  const times = Number.isInteger(n) ? `${n}번씩` : `평균 ${fmtNum(n)}번씩`;
  return `글에서는 딱 잘라 쓰셨는데, 말할 때는 답마다 '${e.phrase}'${jo.i(e.phrase)} ${times} 붙었어요.`;
}

/** 시작하기까지 칸의 비교 한 줄 */
export function latencyLine(l: HabitLatency): string {
  const fast = l.byCategory[0];
  const slow = l.byCategory[l.byCategory.length - 1];
  return `${fast.label} 질문은 ${fmtNum(fast.avgSec)}초 만에 시작하는데, ${slow.label} 질문에서는 평균 ${fmtNum(slow.avgSec)}초 멈춰요.`;
}

/** 이어 붙이기 칸의 한 줄 ("'그래서' 23번, '그리고' 17번") */
export const linkingLine = (l: HabitLinking) => l.top.map((t) => `'${t.word}' ${t.count}번`).join(', ');

/** 흐름 한 줄 ("줄고 있어요") */
export const trendLabel = (t: HabitTrend | undefined) => (t === 'down' ? '줄고 있어요' : t === 'up' ? '늘고 있어요' : null);
