import type { AnswerRecord, Experience, InterviewSession } from './types.ts';
import type { Goal } from './journey.ts';
import type { ProbeMaterial } from './probeMap.ts';
import { firstAttempts, pickRetryAnswer } from './retry.ts';
import { fillersCount } from './speech.ts';

/**
 * 내 기록 인용 칩: "이 앱은 나를 기억한다"를 화면마다 같은 모양으로 보여 주는 장치.
 * 화면 맥락과 내 데이터를 받아 인용할 기록 하나를 고른다. 지어낸 문장은 만들지 않는다.
 * - quote는 내 답이나 경험 카드에 실제로 있는 글을 그대로 옮긴 것(길면 문장 하나, 절 단위로 자르고 잘린 쪽에 "…"),
 *   또는 내 기록에서 잰 숫자(말버릇 횟수, 점수)다.
 * - 앞뒤의 "음", "어"만 떼고 말은 바꾸지 않는다.
 * - 고를 게 없으면 null (칩을 보여 주지 않는다).
 */

export type RecallKind = 'answer' | 'card' | 'resume' | 'measure' | 'score';

export interface Recall {
  kind: RecallKind;
  /** 내가 한 말이나 적은 글 그대로(verbatim) 또는 잰 것 (예: `"음" 2번, "어" 2번`) */
  quote: string;
  /** quote가 내 글 그대로면 true (따옴표로 감싼다). 잰 숫자면 false */
  verbatim: boolean;
  /** quote 뒤에 붙는 말끝: '라고 답했어요', '라고 적었어요', '이었어요', ' 동안 답했어요' */
  verb: string;
  /** 점수 칩의 점수 (예: "54점"). 그때 한 말은 quote */
  figure?: string;
  /** 그 기록의 날짜 (ISO) */
  when: string;
  /** 어디서: "CJ제일제당 모의면접 3번 질문", "경험 카드 '…'" */
  source: string;
  /** 그 기록으로 가는 주소 */
  href: string;
}

export type RecallContext =
  /** 오늘 "지금 할 일". href는 그 할 일의 주소 (목표나 결과 주소에서 id를 읽는다) */
  | { screen: 'today'; href: string }
  | { screen: 'goal'; goalId: string }
  /** 보고서 질문 하나. 이 면접보다 먼저 한 기록에서 찾는다 */
  | { screen: 'report'; sessionId: string; answer: AnswerRecord }
  | { screen: 'growth' }
  /** 아침 10분: 오늘 답할 질문마다 지난번(어젯밤) 답 */
  | { screen: 'morning'; goalId: string; lasts: (AnswerRecord | null)[] };

export interface RecallData {
  sessions: InterviewSession[];
  cards: Experience[];
  goals: Goal[];
  now?: Date;
}

/** 인용 글 최대 길이 (칩 두 줄 안) */
export const RECALL_MAX = 58;

const FILLER_EDGE = /^(?:(?:음+|어+|아+|그+)[,.…]?\s+)+/;
const FILLER_MID = /\s(?:음+|어+)[,.…]?(?=\s)/g;
const squash = (t: string) => t.replace(/[\s?？.,!~'"“”‘’]/g, '');

/** 문장으로 나눈다 (마침표, 물음표, 느낌표 뒤 공백) */
export function recallSentences(text: string): string[] {
  return text
    .split(/(?<=[.?!。])\s+|\n+/)
    // 앞과 중간에 홀로 끼어든 "음", "어"만 뗀다. 다른 말은 그대로
    .map((s) => s.trim().replace(FILLER_EDGE, '').replace(FILLER_MID, ' ').trim())
    // 따옴표 뒤에 "라고"가 붙으니 끝의 마침표만 뗀다
    .map((s) => s.replace(/[.。]+$/, ''))
    .filter((s) => s.length >= 4);
}

/**
 * 길면 절 단위로 자른다. 한국어는 말끝에 뜻이 있어서 뒤쪽 절을 먼저 남기고, 안 되면 앞쪽 절, 그래도 길면 낱말 경계에서 뒤쪽.
 * 잘린 쪽에 "…"를 붙여 원문 일부라는 걸 드러낸다. 글자를 바꾸거나 이어 붙이지 않는다.
 */
export function clipQuote(text: string, max = RECALL_MAX): string {
  const t = text.trim().replace(/\s+/g, ' ');
  if (t.length <= max) return t;
  const parts = t.split(/(?<=,)\s+/);
  if (parts.length > 1) {
    for (let i = 1; i < parts.length; i++) {
      const tail = parts.slice(i).join(' ');
      if (tail.length <= max && tail.length >= 10) return `…${tail}`;
    }
    for (let i = parts.length - 1; i >= 1; i--) {
      const head = parts.slice(0, i).join(' ').replace(/,$/, '');
      if (head.length <= max && head.length >= 10) return `${head}…`;
    }
  }
  const words = t.split(' ');
  let tail = '';
  for (let i = words.length - 1; i >= 0; i--) {
    const next = tail ? `${words[i]} ${tail}` : words[i];
    if (next.length > max - 1) break;
    tail = next;
  }
  return tail ? `…${tail}` : `${t.slice(0, max - 1)}…`;
}

const HAS_NUMBER = /\d|[한두세네]\s?(배|번|명|개|주|달)|절반|반으로/;
const HEDGE = /것 같|듯합니다|듯해요|잘 모르|기억이 (잘 )?안/;

/**
 * 답 하나에서 인용할 문장. 다시 볼 만한 문장을 먼저: 숫자와 흐린 말끝이 함께 있는 문장, 숫자, 흐린 말끝, 그다음 첫 문장.
 * want가 있으면 그 말이 든 문장을 먼저 (같은 경험 카드 이야기).
 */
export function tellingSentence(text: string, want: string[] = []): string | null {
  const ss = recallSentences(text);
  if (!ss.length) return null;
  const score = (s: string) => (want.some((w) => s.includes(w)) ? 10 : 0) + (HAS_NUMBER.test(s) ? 2 : 0) + (HEDGE.test(s) ? 3 : 0) + (s.length >= 12 ? 1 : 0);
  let best = ss[0];
  for (const s of ss) if (score(s) > score(best)) best = s;
  return clipQuote(best);
}

/** 기록이 어느 면접의 몇 번 질문인지 */
export function sessionLabel(s: InterviewSession): string {
  if (s.goalId) return `${s.target.company} 모의면접`;
  if (s.drill === 'daily' || !s.drill) return '오늘의 3분 면접';
  return '연습 면접';
}

function answerSource(s: InterviewSession, a: AnswerRecord): string {
  const firsts = firstAttempts(s);
  const i = firsts.findIndex((x) => x.questionId === a.questionId);
  // 한 문제짜리 연습은 번호를 붙이지 않는다
  return firsts.length > 1 && i >= 0 ? `${sessionLabel(s)} ${i + 1}번 질문` : sessionLabel(s);
}

function fromAnswer(s: InterviewSession, a: AnswerRecord, want: string[] = []): Recall | null {
  if (!a.transcript.trim()) return null;
  const quote = tellingSentence(a.transcript, want);
  if (!quote) return null;
  return { kind: 'answer', quote, verbatim: true, verb: '라고 답했어요', when: s.createdAt, source: answerSource(s, a), href: `#/report/${s.id}` };
}

function fromCard(c: Experience, line?: string): Recall | null {
  const text = line ?? (c.result.trim() || c.action.trim());
  const first = recallSentences(text)[0];
  if (!first) return null;
  return { kind: 'card', quote: clipQuote(first), verbatim: true, verb: '라고 적었어요', when: c.createdAt ?? '', source: `경험 카드 '${clipQuote(c.title, 22)}'`, href: '#/me/cards' };
}

const done = (sessions: InterviewSession[]) => sessions.filter((s) => s.status === 'completed' && s.answers.some((a) => a.transcript.trim())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** 이 목표와 이어진 경험 카드. 공고 비교에서 채운 요건(필수 먼저)에 이어진 카드, 그다음 조금 채운 요건 */
export function goalCards(goal: Goal, cards: Experience[]): Experience[] {
  const gaps = goal.roadmap?.gaps ?? [];
  const rank = (g: (typeof gaps)[number]) => (g.coverage === 'covered' ? 0 : g.coverage === 'weak' ? 2 : 9) + (g.tier === 'required' ? 0 : 1);
  const ids = [...gaps].filter((g) => g.coverage !== 'none').sort((a, b) => rank(a) - rank(b)).flatMap((g) => g.cardIds ?? []);
  return [...new Set(ids)].map((id) => cards.find((c) => c.id === id)).filter((c): c is Experience => !!c);
}

/** 경험 카드를 답에서 알아볼 낱말 (제목과 기관에서 두 글자 넘는 말, 흔한 말은 뺀다) */
const COMMON = new Set(['경험', '운영', '관리', '개선', '조사', '진출', '프로젝트', '활동', '대학생', '캠페인']);
export function cardWords(c: Pick<Experience, 'title' | 'org'>): string[] {
  return [...new Set(`${c.title} ${c.org}`.split(/[\s,()·]+/).filter((w) => w.length >= 2 && !COMMON.has(w)))];
}

/** 답이 이야기하는 경험 카드. 카드 낱말이 가장 많이 든 카드 하나 */
export function cardOfAnswer(text: string, cards: Experience[]): Experience | null {
  let best: { c: Experience; n: number } | null = null;
  for (const c of cards) {
    const n = cardWords(c).filter((w) => text.includes(w)).length;
    if (n > 0 && (!best || n > best.n)) best = { c, n };
  }
  return best?.c ?? null;
}

const qWords = (t: string) => new Set(t.split(/\s+/).map((w) => w.replace(/[?？.,!~'"“”‘’]/g, '')).filter((w) => w.length >= 2));
/** 같은 질문: 글이 같거나 한쪽이 다른 쪽을 품거나, 두 글자 넘는 낱말이 넷 넘게 겹친다 (꼬리질문이 조금 다르게 물을 때) */
export function sameQuestion(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  if (x.length < 6 || y.length < 6) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const wa = qWords(a);
  return [...qWords(b)].filter((w) => wa.has(w)).length >= 4;
}

function pickToday(href: string, d: RecallData): Recall | null {
  const all = done(d.sessions);
  const sessionId = /#\/(?:report|interview)\/([^/?#]+)/.exec(href)?.[1];
  if (sessionId) {
    const s = all.find((x) => x.id === sessionId);
    const a = s && pickRetryAnswer(s);
    if (s && a) return fromAnswer(s, a);
  }
  const goalId = /#\/(?:goal|morning)\/([^/?#]+)/.exec(href)?.[1];
  const goal = goalId ? d.goals.find((g) => g.id === goalId) : undefined;
  if (goal) {
    // 이 회사 연습에서 가장 최근, 다시 볼 만한 답
    const s = all.find((x) => x.goalId === goal.id);
    const a = s && pickRetryAnswer(s);
    if (s && a) return fromAnswer(s, a);
    const c = goalCards(goal, d.cards)[0];
    return c ? fromCard(c) : null;
  }
  const s = all[0];
  const a = s && pickRetryAnswer(s);
  return s && a ? fromAnswer(s, a) : null;
}

function pickGoal(goalId: string, d: RecallData): Recall | null {
  const goal = d.goals.find((g) => g.id === goalId);
  if (!goal) return null;
  for (const c of goalCards(goal, d.cards)) {
    const r = fromCard(c);
    if (r) return r;
  }
  // 이어진 카드가 없으면 이 회사 연습에서 한 답
  const s = done(d.sessions).find((x) => x.goalId === goal.id);
  const a = s && pickRetryAnswer(s);
  return s && a ? fromAnswer(s, a) : null;
}

function pickReport(sessionId: string, answer: AnswerRecord, d: RecallData): Recall | null {
  const here = d.sessions.find((s) => s.id === sessionId);
  const before = done(d.sessions).filter((s) => s.id !== sessionId && (!here || s.createdAt < here.createdAt));
  // 1) 다른 날 같은 질문에 한 답
  for (const s of before) {
    const hit = firstAttempts(s).find((a) => a.transcript.trim() && sameQuestion(a.question.text, answer.question.text));
    if (hit) return fromAnswer(s, hit);
  }
  // 2) 같은 경험 카드 이야기를 한 예전 답
  const card = cardOfAnswer(`${answer.question.text} ${answer.transcript}`, d.cards);
  if (!card) return null;
  const words = cardWords(card);
  for (const s of before) {
    const hit = firstAttempts(s).find((a) => a.transcript.trim() && words.some((w) => `${a.question.text} ${a.transcript}`.includes(w)));
    if (hit) return fromAnswer(s, hit, words);
  }
  // 3) 그 경험 카드에 적어 둔 글
  return fromCard(card);
}

const DAY = 86_400_000;

function pickGrowth(d: RecallData): Recall | null {
  const now = (d.now ?? new Date()).getTime();
  const scored = done(d.sessions).filter((s) => typeof s.summary?.overallScore === 'number');
  // 2주 넘은 기록 중 가장 오래된 것, 없으면 1주 넘은 것
  const old = scored.filter((s) => now - Date.parse(s.createdAt) >= 14 * DAY);
  const s = (old.length ? old : scored.filter((x) => now - Date.parse(x.createdAt) >= 7 * DAY)).at(-1);
  if (!s) return null;
  const a = pickRetryAnswer(s);
  const said = a && fromAnswer(s, a);
  if (!said) return null;
  return { ...said, kind: 'score', figure: `${s.summary!.overallScore}점`, source: sessionLabel(s) };
}

function fillerRecall(s: InterviewSession, a: AnswerRecord): Recall | null {
  const words = [...a.metrics.fillers].filter((f) => f.count > 0).sort((x, y) => y.count - x.count);
  if (!words.length) return null;
  const quote = words
    .slice(0, 2)
    .map((f) => `"${f.word}" ${f.count}번`)
    .join(', ');
  return { kind: 'measure', quote, verbatim: false, verb: '이었어요', when: s.createdAt, source: answerSource(s, a), href: `#/report/${s.id}` };
}

const hasFillers = (a: AnswerRecord | null): a is AnswerRecord => !!a && fillersCount(a) && a.metrics.fillerTotal >= 2;

/**
 * 아침 10분: 오늘 답할 질문의 지난 답(어젯밤 먼저)에서 잰 것.
 * 1) 말버릇을 센 수 2) 시간을 넘긴 답이면 걸린 시간 3) 이 회사 연습에서 가장 최근에 말버릇이 나온 답 4) 그 답에서 한 말
 */
function pickMorning(goalId: string, lasts: (AnswerRecord | null)[], d: RecallData): Recall | null {
  const sessionOf = (a: AnswerRecord) => d.sessions.find((s) => s.answers.includes(a));
  for (const a of lasts.filter(hasFillers).sort((a, b) => b.metrics.fillerTotal - a.metrics.fillerTotal)) {
    const s = sessionOf(a);
    const r = s && fillerRecall(s, a);
    if (r) return r;
  }
  for (const a of lasts) {
    if (!a || a.typed || a.metrics.measured === false || a.metrics.timeStatus !== 'over') continue;
    const s = sessionOf(a);
    if (!s) continue;
    const sec = Math.round(a.metrics.durationSec);
    const quote = sec >= 60 ? `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ''}` : `${sec}초`;
    return { kind: 'measure', quote, verbatim: false, verb: ' 동안 답했어요', when: s.createdAt, source: answerSource(s, a), href: `#/report/${s.id}` };
  }
  for (const s of done(d.sessions).filter((x) => x.goalId === goalId)) {
    const a = firstAttempts(s).find(hasFillers);
    const r = a && fillerRecall(s, a);
    if (r) return r;
  }
  for (const a of lasts) {
    const s = a && sessionOf(a);
    const r = s && a && fromAnswer(s, a);
    if (r) return r;
  }
  return null;
}

/** 화면 맥락에 맞는 내 기록 하나. 없으면 null */
export function pickRecall(ctx: RecallContext, d: RecallData): Recall | null {
  switch (ctx.screen) {
    case 'today':
      return pickToday(ctx.href, d);
    case 'goal':
      return pickGoal(ctx.goalId, d);
    case 'report':
      return pickReport(ctx.sessionId, ctx.answer, d);
    case 'growth':
      return pickGrowth(d);
    case 'morning':
      return pickMorning(ctx.goalId, ctx.lasts, d);
  }
}

/** 찌를 곳 지도의 재료 한 줄을 같은 칩 모양으로. 재료 문장은 probeMaterial이 내 자료에서 그대로 옮긴 것 */
export function recallFromMaterial(m: ProbeMaterial, cards: Experience[], resumeAt = ''): Recall {
  const card = m.kind === 'card' ? cards.find((c) => c.title === m.title) : undefined;
  return {
    kind: m.kind === 'card' ? 'card' : 'resume',
    quote: clipQuote(m.line.trim().replace(/[.。]+$/, '')),
    verbatim: true,
    verb: '라고 적었어요',
    when: card?.createdAt ?? resumeAt,
    source: m.kind === 'card' ? `경험 카드 '${clipQuote(m.title, 22)}'` : '표준 이력서',
    href: m.kind === 'card' ? '#/me/cards' : '#/me/profile/docs',
  };
}
