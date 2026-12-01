import type { AnalyzeInput, FillerHit, SpeechMetrics } from './speech.ts';
import { analyzeVoice } from './voiceData.ts';

/**
 * 영어로 답하기 연습. 외국계 2차 면접에서 자주 나오는 영어 자기소개와 그 답을 파고드는 꼬리질문 한두 개만 짧게 한다.
 * 질문과 꼬리질문, 바꾼 문장 예시는 영어로, 설명과 보고서는 한국어로 보여 준다.
 * 이 파일은 AI 없이 결정적으로 계산하는 부분: 영어 말버릇(um, uh, like, you know), 말속도(분당 단어), 공고에서 영어 면접 찾기.
 */

export type AnswerLang = 'ko' | 'en';

/** 면접이 영어로 진행되는지. 언어 칸이 없으면 한국어 */
export function isEnglish(t: { language?: AnswerLang } | null | undefined): boolean {
  return t?.language === 'en';
}

/** 영어 자기소개 세트의 질문 수: 자기소개 하나, 지원 동기까지 하면 둘 (꼬리질문은 원 질문 하나에 둘까지 이어 붙는다, followUpChain.ts) */
export function englishQuestionCount(withMotivation: boolean): number {
  return withMotivation ? 2 : 1;
}

// ───────── 공고에서 영어 면접 찾기 ─────────

const ENGLISH_INTERVIEW = /영어\s?(면접|인터뷰|PT|프레젠테이션)|영어로\s?(진행|면접|답|자기소개)|english\s+(interview|presentation)|interview(s)?\s+(will\s+be\s+)?(conducted\s+)?in\s+english/i;
const FOREIGN_COMPANY = /외국계|글로벌\s?(기업|회사)|다국적\s?기업|해외\s?본사|(미국|유럽|일본|독일|프랑스|영국|스위스)\s?계\s?(기업|회사)?|multinational|global\s+company/i;
const ENGLISH_SKILL = /비즈니스\s?영어|영어\s?(능통|가능|회화|커뮤니케이션|소통|구사|능력)|business\s+(level\s+)?english|fluent\s+(in\s+)?english|english\s+(fluency|proficiency|speaking|communication)|\bopic\b|토익\s?스피킹|toeic\s+speaking|\bEnglish\b/i;

export interface EnglishHint {
  /** 왜 권하는지 한 줄 (해요체) */
  reason: string;
}

/**
 * 공고나 회사 소개에 영어 면접, 외국계, 영어 능력 이야기가 있으면 영어 자기소개 연습을 권한다. 없으면 null.
 * 순서: 영어 면접이라고 적혀 있으면 가장 먼저, 다음은 외국계, 그다음 영어 능력 요건
 */
export function englishPracticeHint(goal: { postingText?: string; extraNotes?: string; research?: { companySummary?: string } | null }): EnglishHint | null {
  const text = [goal.postingText, goal.extraNotes, goal.research?.companySummary].filter(Boolean).join('\n');
  if (!text) return null;
  if (ENGLISH_INTERVIEW.test(text)) return { reason: '공고에 영어 면접 이야기가 있어요. 영어 자기소개와 꼬리질문을 미리 해 봐요.' };
  if (FOREIGN_COMPANY.test(text)) return { reason: '외국계 회사는 면접 중에 영어 자기소개를 시키는 일이 많아요. 짧게 미리 해 봐요.' };
  if (ENGLISH_SKILL.test(text)) return { reason: '공고에 영어 능력이 적혀 있어요. 면접에서 영어로 물어볼 수 있어요.' };
  return null;
}

// ───────── 영어 말하기 분석 ─────────

/** 들린 그대로 받아 적었을 때만 보이는 소리 말버릇. 기기 받아쓰기는 대개 지운다 */
const SOUND_FILLERS = /^(u+m+|u+h+m*|e+r+m*|a+h+|h+m+|m+)$/;
/** 낱말 말버릇: 기기 받아쓰기도 지우지 않는다 */
const PHRASE_FILLERS = ['you know', 'i mean', 'sort of like', 'kind of like'];
/** "like"를 말버릇으로 보지 않는 앞말 (I'd like, would like, looks like, feel like, just like) */
const LIKE_OK_BEFORE = new Set(["i'd", 'would', "we'd", "you'd", "they'd", 'looks', 'look', 'looked', 'feel', 'felt', 'feels', 'seems', 'seemed', 'sounds', 'sound', 'just', 'things', 'something', 'anything', 'nothing', 'really', 'also', 'not', "don't", "didn't", 'i', 'we', 'you', 'they', 'to', 'more', 'most']);
/** 앞말이 이것이면 뒤에 무엇이 와도 "like"를 말버릇으로 본다 */
const LIKE_FILLER_BEFORE = new Set(['and', 'so', 'but', 'um', 'uh', 'like']);

interface EnWord {
  word: string;
  /** 이 낱말 앞에 쉼표나 말줄임이 있었는지 */
  pauseBefore: boolean;
  /** 이 낱말 뒤에 쉼표나 말줄임이 있었는지 */
  pauseAfter: boolean;
}

function enWords(text: string): EnWord[] {
  const out: EnWord[] = [];
  let pendingPause = false;
  for (const raw of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (!raw) continue;
    const lead = /^[,…]|^\.\.|^-/.test(raw);
    const word = raw.toLowerCase().replace(/[“”"()!?;:]/g, '').replace(/^[,.…-]+|[,.…-]+$/g, '').replace(/’/g, "'");
    const pauseAfter = /[,…]$|\.\.$|-$/.test(raw);
    if (!word) {
      if (out.length) out[out.length - 1].pauseAfter = true;
      pendingPause = true;
      continue;
    }
    out.push({ word, pauseBefore: pendingPause || lead, pauseAfter });
    pendingPause = pauseAfter;
  }
  return out;
}

/** 영어 답변의 낱말 수 (숫자도 한 낱말로) */
export function countEnglishWords(text: string): number {
  return (text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?|\d+(?:[.,]\d+)*%?/g) ?? []).length;
}

/**
 * 영어 말버릇. verbatim(들린 그대로 받아 적음)이 아니면 um, uh 같은 소리는 이미 지워져 있어서 세지 않고,
 * like, you know, I mean 같은 낱말 말버릇만 센다.
 * "like"는 앞뒤에 쉼표가 있거나 "and like", "so like"처럼 이어 붙일 때만 센다 ("I'd like to", "looks like"는 정상 문장)
 */
export function detectEnglishFillers(text: string, verbatim = true): FillerHit[] {
  const ws = enWords(text);
  const counts = new Map<string, number>();
  const add = (k: string) => counts.set(k, (counts.get(k) ?? 0) + 1);
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i].word;
    if (SOUND_FILLERS.test(w)) {
      if (verbatim) add(/^u+h/.test(w) ? 'uh' : /^e+r/.test(w) ? 'er' : 'um');
      continue;
    }
    if (w === 'like') {
      const prev = ws[i - 1]?.word;
      const next = ws[i + 1]?.word;
      // "like I said"처럼 말을 고르는 꼴도 정상 문장이라 뺀다
      if (next === 'i' && ws[i + 2]?.word === 'said') continue;
      if (prev && LIKE_OK_BEFORE.has(prev) && !ws[i].pauseBefore) continue;
      if (ws[i].pauseBefore || ws[i].pauseAfter || (prev && LIKE_FILLER_BEFORE.has(prev))) add('like');
    }
  }
  const flat = ` ${ws.map((w) => w.word).join(' ')} `;
  for (const p of PHRASE_FILLERS) {
    // "you know what I mean"이나 "do you know"는 묻는 말이라 빼고 센다
    const re = new RegExp(`(?<= )${p}(?= )`, 'g');
    let c = 0;
    for (const m of flat.matchAll(re)) {
      const before = flat.slice(0, m.index).trimEnd().split(' ').pop();
      const after = flat.slice(m.index! + p.length).trimStart().split(' ')[0];
      if (p === 'you know' && (before === 'do' || before === 'did' || before === "don't" || before === 'if' || after === 'how' || after === 'what' || after === 'that' || after === 'the' || after === 'about' || after === 'why')) continue;
      if (p === 'i mean' && (after === 'it' || after === 'that')) continue;
      c += 1;
    }
    if (c) counts.set(p, (counts.get(p) ?? 0) + c);
  }
  return [...counts].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count);
}

/** 강조로 일부러 되풀이하는 말 */
const EN_EMPHASIS = new Set(['very', 'really', 'so', 'many', 'more', 'much', 'step', 'one', 'had', 'that', 'no', 'bye', 'yes', 'again', 'far', 'long', 'over', 'better', 'by', 'little', 'day', 'side']);

/** 같은 낱말 되풀이("I I", "the the")와 "I mean"으로 고쳐 말한 곳 (들린 그대로 받아 적었을 때만 쓸 수 있다) */
export function detectEnglishRepetitions(text: string): string[] {
  const ws = enWords(text).map((w) => w.word).filter((w) => !SOUND_FILLERS.test(w));
  const reps: string[] = [];
  let i = 0;
  while (i < ws.length) {
    let j = i + 1;
    while (j < ws.length && ws[j] === ws[i]) j++;
    if (j - i >= 2 && !EN_EMPHASIS.has(ws[i])) {
      reps.push(ws.slice(i, j).join(' '));
      i = j;
      continue;
    }
    i++;
  }
  return reps;
}

/** 흐린 말: "kind of", "sort of", "I guess", "maybe", "probably", "I'm not sure". "I think"는 영어 면접에서 흔해서 세지 않는다 */
const EN_HEDGES = /\b(kind of|sort of|i guess|maybe|probably|i'm not sure|i am not sure|i suppose|more or less|somewhat)\b/g;

export function countEnglishHedges(text: string): number {
  // "kind of like"는 말버릇으로 이미 센다
  return (text.toLowerCase().replace(/’/g, "'").replace(/\b(kind|sort) of like\b/g, ' ').match(EN_HEDGES) ?? []).length;
}

/** 면접에서 듣기 편한 영어 말속도 (분당 낱말). 영어가 모국어가 아닌 지원자 면접 답변으로 잡았다 */
export const EN_PACE_RANGE = { min: 100, max: 170 } as const;

const LONG_PAUSE_MS = 2500;
const SHORT_PAUSE_MS = 1200;

/**
 * 영어 답변 말하기 지표. 한국어 말버릇과 형태소 분석은 쓰지 않는다.
 * 말속도는 분당 낱말 수(wordsPerMin)로 잰다. 예전 화면이 읽는 syllablesPerMin 칸에도 같은 값을 넣고 lang='en'으로 표시한다
 */
export function analyzeEnglishSpeech(input: AnalyzeInput): SpeechMetrics {
  const transcript = input.transcript.replace(/\s+/g, ' ').trim();
  const durationSec = Math.max(0, input.durationMs / 1000);
  const minutes = Math.max(durationSec / 60, 1 / 60);
  const verbatim = !!input.verbatim;
  // 말 막힘과 되풀이를 빼기로 했으면 말버릇, 되풀이, 끊김, 첫마디까지 걸린 시간을 세지 않는다
  const exempt = !!input.fluencyExempt;

  const finalFillers = exempt ? [] : detectEnglishFillers(transcript, verbatim);
  const rawFillers = input.rawTranscript && !exempt ? detectEnglishFillers(input.rawTranscript, verbatim) : [];
  const fillers = sum(rawFillers) > sum(finalFillers) ? rawFillers : finalFillers;
  const fillerTotal = sum(fillers);
  const repetitions = verbatim && !exempt ? detectEnglishRepetitions(transcript) : [];
  const hedgeCount = countEnglishHedges(transcript);

  const pauses = input.driving || exempt ? [] : (input.pauses ?? []);
  const startLatencyMs = input.driving || exempt ? 0 : (input.segments?.[0]?.startMs ?? (pauses[0]?.startMs === 0 ? pauses[0].durationMs : 0));
  const innerPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= LONG_PAUSE_MS);
  const shortPauses = pauses.filter((p) => p.startMs > 0 && p.durationMs >= SHORT_PAUSE_MS && p.durationMs < LONG_PAUSE_MS).length;
  const shortPerMin = shortPauses / minutes;
  const longestPauseSec = innerPauses.reduce((m, p) => Math.max(m, p.durationMs), 0) / 1000;

  const wordCount = countEnglishWords(transcript);
  const measured = wordCount >= 6;
  const silentMs = (input.pauses ?? []).reduce((s, p) => s + p.durationMs, 0);
  const speakingMin = Math.max((input.durationMs - silentMs) / 60000, minutes * 0.4);
  const wordsPerMin = Math.round(wordCount / speakingMin);
  const paceStatus = !measured ? 'ok' : wordsPerMin < EN_PACE_RANGE.min ? 'slow' : wordsPerMin > EN_PACE_RANGE.max ? 'fast' : 'ok';

  const limit = input.timeLimitSec;
  const overBySec = Math.max(0, Math.round(durationSec - limit));
  const timeStatus = durationSec > limit + 10 ? 'over' : durationSec < limit * 0.35 ? 'too-short' : 'ok';
  const fillerPerMin = Math.round((fillerTotal / minutes) * 10) / 10;
  // 목소리 데이터는 말의 뜻과 상관없이 소리로만 재서 영어 답에도 그대로 쓴다
  const voice = input.prosody ? analyzeVoice(input.prosody) : undefined;

  let score = 100;
  score -= Math.min(30, fillerPerMin * 4);
  score -= Math.min(15, repetitions.length * 3);
  score -= Math.min(15, innerPauses.length * 4);
  if (shortPerMin >= 3) score -= Math.min(8, shortPauses * 1.5);
  score -= Math.min(10, hedgeCount * 2);
  if (timeStatus === 'over') score -= Math.min(20, 5 + overBySec / 3);
  if (timeStatus === 'too-short') score -= 12;
  if (paceStatus !== 'ok') score -= 8;
  if (startLatencyMs > 5000) score -= 5;

  const notes: string[] = [];
  if (!measured) notes.push('말한 내용이 거의 받아 적히지 않았어요. 마이크 가까이에서 또박또박 다시 답해 보세요.');
  if (fillerPerMin >= 3) notes.push(`${fillers.slice(0, 3).map((f) => `"${f.word}"`).join(', ')} 같은 말버릇이 1분에 ${fillerPerMin}번 나왔어요. 낱말이 안 떠오르면 말 대신 잠깐 쉬어도 괜찮아요.`);
  if (repetitions.length) notes.push(`같은 낱말을 되풀이한 곳이 ${repetitions.length}번 있었어요. 문장 첫 낱말을 정하고 한 박자 쉬고 말해 보세요.`);
  if (shortPerMin >= 3) notes.push(`짧게 머뭇거린 곳이 ${shortPauses}번 있었어요. 할 말을 키워드 세 개로 먼저 정해 두면 줄어요.`);
  if (innerPauses.length) notes.push(`말이 2초 넘게 멈춘 곳이 ${innerPauses.length}번 있었어요. 가장 길게는 ${longestPauseSec.toFixed(1)}초였어요.`);
  if (hedgeCount >= 2) notes.push(`"maybe", "kind of" 같은 흐린 말이 ${hedgeCount}번이에요. 한 일을 말할 땐 "I led", "I built"처럼 딱 잘라 말해 보세요.`);
  if (timeStatus === 'over') notes.push(`${limit}초 안에 말하면 좋은데 ${overBySec}초 더 걸렸어요. 결론부터 말하고 예시는 하나만 남겨 보세요.`);
  if (timeStatus === 'too-short') notes.push('답이 많이 짧았어요. 어떤 일을 했고 결과가 어땠는지 한 문장 더 붙여 보세요.');
  if (paceStatus === 'fast') notes.push(`1분에 ${wordsPerMin}단어로 빨랐어요. ${EN_PACE_RANGE.max}단어 아래로, 문장 끝에서 한 박자 쉬어 주세요.`);
  if (paceStatus === 'slow') notes.push(`1분에 ${wordsPerMin}단어로 조금 느렸어요. 짧은 문장으로 끊으면 ${EN_PACE_RANGE.min}단어쯤은 금방 넘어요.`);
  if (input.driving) notes.push('운전 중 연습이라 말 끊김은 세지 않았어요.');
  if (startLatencyMs > 5000) notes.push(`첫마디까지 ${(startLatencyMs / 1000).toFixed(1)}초가 걸렸어요. 첫 문장을 하나 정해 두면 편해요.`);

  return {
    lang: 'en',
    ...(exempt ? { fluencyExempt: true } : {}),
    wordsMeasured: verbatim,
    measured,
    durationSec: Math.round(durationSec),
    timeLimitSec: limit,
    timeStatus,
    overBySec,
    charCount: transcript.length,
    syllablesPerMin: wordsPerMin,
    wordsPerMin,
    paceStatus,
    fillers,
    fillerTotal,
    fillerPerMin,
    repetitions,
    longPauses: innerPauses.length,
    shortPauses,
    longestPauseSec,
    startLatencySec: Math.round(startLatencyMs / 100) / 10,
    ...(voice ? { voice } : {}),
    hedgeCount,
    ...(input.driving ? { driving: true } : {}),
    deliveryScore: measured ? Math.max(0, Math.round(score)) : 0,
    notes,
  };
}

function sum(hits: FillerHit[]): number {
  return hits.reduce((s, h) => s + h.count, 0);
}

// ───────── 영어 자기소개 초안 ─────────

/** 영어 자기소개 버전 종류 */
export type EnglishIntroKind = 'intro30' | 'intro60';
export const ENGLISH_INTRO: Record<EnglishIntroKind, { label: string; seconds: number; question: string; koreanKind: 'intro30' | 'intro60' }> = {
  intro30: { label: '30초 영어 자기소개', seconds: 30, question: 'Could you briefly introduce yourself?', koreanKind: 'intro30' },
  intro60: { label: '1분 영어 자기소개', seconds: 60, question: 'Please tell me about yourself.', koreanKind: 'intro60' },
};

/** 말하기 편한 영어 길이: 1초에 2~2.5낱말 */
export function englishWordBudget(seconds: number): { min: number; max: number } {
  return { min: Math.round(seconds * 1.8), max: Math.round(seconds * 2.5) };
}

/**
 * 초안에 있는 숫자 중 바탕 글(한국어 자기소개, 경험 카드)에 없는 것. 영어로 옮기며 숫자를 지어내지 않았는지 사용자가 확인하게 보여 준다.
 * "12%"와 "12 퍼센트", "3 years"와 "3년"은 같은 숫자로 본다. 1~10을 영어 낱말로 쓴 것(three)은 센다
 */
export function numbersNotInSource(draft: string, source: string): string[] {
  const WORDS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12', twenty: '20', hundred: '100' };
  const norm = (n: string) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '');
  const inSource = new Set((source.match(/\d+(?:[.,]\d+)*/g) ?? []).map(norm));
  // 한국어 "삼 년" 같은 숫자 낱말은 드물어서 숫자만 본다
  const out: string[] = [];
  for (const m of draft.matchAll(/\d+(?:[.,]\d+)*%?|\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|hundred)\b/gi)) {
    const raw = m[0];
    const n = /^\d/.test(raw) ? norm(raw.replace(/%$/, '')) : WORDS[raw.toLowerCase()];
    // "one of the"처럼 숫자가 아닌 one은 넘긴다
    if (raw.toLowerCase() === 'one') continue;
    if (n && !inSource.has(n) && !out.includes(raw)) out.push(raw);
  }
  return out;
}
