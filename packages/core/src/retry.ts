import { trustedFeedback, type AnswerRecord, type InterviewSession } from './types.ts';
import { deliveryCounts, fillersCount } from './speech.ts';
import { withJosa } from './jobs.ts';
import { localDay } from './date.ts';

/**
 * 앱의 핵심 고리: 말로 답해 보고 → 약한 곳을 알고 → 같은 질문에 다시 답해 나아진 걸 확인한다.
 * 다시 답할 질문 하나를 고르고, 다시 답했는지, 다른 날 같은 질문에 답했을 때 무엇과 견줄지를 정한다.
 * 다시 답하기는 늘 처음 답한 면접 결과 안에서 한다. 그래야 첫 시도와 나란히 비교된다.
 */

/** 점수 중 하나라도 이보다 낮으면 다시 답할 만한 답으로 본다 */
export const RETRY_WEAK_BELOW = 80;

/** 오늘 할 일과 연습 탭에서 다시 답하자고 권하는 기간 (오늘, 어제, 그저께에 한 면접) */
const RETRY_DAYS = 3;

export function firstAttempts(s: Pick<InterviewSession, 'answers'>): AnswerRecord[] {
  return s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
}

/**
 * 다시 답할 질문 고르기. 판단은 이미 받은 AI 평가로 한다:
 * 1) AI 정리가 고칠 점을 집은 답변 2) 답변 평가 점수(내용과 적합도)가 가장 낮은 답변 3) 평가가 없으면 첫 답변.
 * 나중에 Decision AI로 옮길 때 이 함수만 바꾸면 된다.
 */
export function pickRetryAnswer(session: InterviewSession): AnswerRecord | null {
  const firsts = firstAttempts(session).filter((a) => a.transcript.trim());
  if (!firsts.length) return null;
  const fixN = session.summary?.topFix?.answerNumber ?? 0;
  const byFix = fixN >= 1 ? session.answers[fixN - 1] : undefined;
  if (byFix) return firsts.find((a) => a.questionId === byFix.questionId) ?? byFix;
  // "이 평가 틀렸어요"를 누른 평가는 점수로 보지 않는다
  const total = (a: AnswerRecord) => trustedFeedback(a)!.contentScore + trustedFeedback(a)!.fitScore;
  const scored = firsts.filter((a) => trustedFeedback(a));
  if (scored.length) return [...scored].sort((a, b) => total(a) - total(b))[0];
  return firsts[0];
}

/** 답 하나의 가장 낮은 점수 (내용, 적합도, 잴 수 있었으면 전달력). 잰 점수가 없으면 null */
export function weakestScore(a: AnswerRecord): number | null {
  const fb = trustedFeedback(a);
  const xs = [fb?.contentScore, fb?.fitScore, deliveryCounts(a) ? a.metrics.deliveryScore : undefined].filter((x): x is number => typeof x === 'number');
  return xs.length ? Math.min(...xs) : null;
}

const squash = (t: string) => t.replace(/\s+/g, '');

export interface RetryTarget {
  /** 첫 시도 */
  first: AnswerRecord;
  /** 몇 번째 질문인지 (1부터) */
  n: number;
  /** 이 결과 안에서 가장 최근에 다시 답한 것. 아직 안 했으면 null */
  latest: AnswerRecord | null;
  /** 점수가 낮아 다시 답할 만한지 */
  weak: boolean;
  /** 이 답에서 잰 것 중 가장 눈에 띄는 한 가지. 예: "음"이 5번 나왔어요. 잰 것이 없으면 빈 문자열 */
  reason: string;
  /** AI 정리가 이 답에서 집은, 내가 실제로 한 말. 답에 없으면 빈 문자열 */
  quote: string;
}

/** 다시 답할 이유를 잰 값으로 한 문장. 지어내지 않고 이 답에서 잰 것만 쓴다 */
export function retryReason(a: AnswerRecord): string {
  const top = fillersCount(a) ? [...a.metrics.fillers].sort((x, y) => y.count - x.count)[0] : undefined;
  if (top && top.count >= 3) return `"${top.word}"${withJosa(top.word, '이', '가').slice(-1)} ${top.count}번 나왔어요`;
  if (!a.typed && a.metrics.timeStatus === 'over') return `${a.metrics.timeLimitSec}초 질문에 ${a.metrics.durationSec}초 동안 답했어요`;
  if (deliveryCounts(a) && a.metrics.deliveryScore < RETRY_WEAK_BELOW) return `전달력이 ${a.metrics.deliveryScore}점이었어요`;
  const fb = trustedFeedback(a);
  if (fb && fb.contentScore < RETRY_WEAK_BELOW) return `내용 점수가 ${fb.contentScore}점이었어요`;
  if (fb && fb.fitScore < RETRY_WEAK_BELOW) return `적합도가 ${fb.fitScore}점이었어요`;
  return '';
}

/** AI 정리가 이 질문에서 집은 말. 실제 답에 그대로 있을 때만 쓴다 */
function quoteOf(session: InterviewSession, first: AnswerRecord): string {
  const fix = session.summary?.topFix;
  const at = fix && fix.answerNumber >= 1 ? session.answers[fix.answerNumber - 1] : undefined;
  const quote = fix?.quote?.trim() ?? '';
  if (!at || at.questionId !== first.questionId || squash(quote).length < 2) return '';
  return squash(first.transcript).includes(squash(quote)) ? quote : '';
}

/** 화면 문장에 넣을 질문. 길면 앞부분만, 끝의 마침표는 뗀다 (물음표는 둔다) */
export function shortQuestion(text: string, max = 28): string {
  const t = text.trim().replace(/\.+$/, '');
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

/** 이 결과에서 다시 답할 질문. "이 평가 틀렸어요"를 누른 답은 권하지 않는다 */
export function retryTarget(session: InterviewSession): RetryTarget | null {
  const first = pickRetryAnswer(session);
  if (!first || first.feedbackDisputed) return null;
  const n = firstAttempts(session).findIndex((a) => a.questionId === first.questionId) + 1;
  const later = session.answers.filter((a) => a.questionId === first.questionId && a !== first);
  const score = weakestScore(first);
  return { first, n, latest: later.at(-1) ?? null, weak: score !== null && score < RETRY_WEAK_BELOW, reason: retryReason(first), quote: quoteOf(session, first) };
}

/** 고른 질문 하나를 다시 답할 대상으로. 경험을 채운 뒤 그 질문으로 돌아올 때 쓴다. 없는 질문이면 null */
export function retryTargetOf(session: InterviewSession, questionId: string): RetryTarget | null {
  const firsts = firstAttempts(session);
  const i = firsts.findIndex((a) => a.questionId === questionId && a.transcript.trim());
  if (i < 0) return null;
  const first = firsts[i]!;
  const later = session.answers.filter((a) => a.questionId === questionId && a !== first);
  const score = weakestScore(first);
  return { first, n: i + 1, latest: later.at(-1) ?? null, weak: score !== null && score < RETRY_WEAK_BELOW, reason: retryReason(first), quote: quoteOf(session, first) };
}

/** 다시 답하기를 바로 여는 결과 화면 주소. 질문을 주면 그 질문으로 연다 */
export const retryHref = (sessionId: string, questionId?: string) => `#/report/${sessionId}/retry${questionId ? `/${encodeURIComponent(questionId)}` : ''}`;

export interface RetryDue extends RetryTarget {
  session: InterviewSession;
  /** 그 면접을 한 날: 오늘, 어제, 그저께 */
  when: string;
}

/**
 * 오늘 다시 답하자고 권할 질문 하나. 최근 사흘 안에 끝낸 면접 중 가장 최근 것부터,
 * 점수가 낮고 아직 다시 답하지 않은 질문(그 결과 안에서든 나중 연습에서든)을 고른다.
 * 다시 답한 뒤 며칠 간격으로 다시 묻는 일은 오늘의 3분 면접(review.ts)이 맡는다.
 */
export function retryDue(sessions: InterviewSession[], today = new Date()): RetryDue | null {
  const day = localDay(today);
  const ago = (iso: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${localDay(iso)}T00:00:00Z`)) / 86400000);
  const recent = sessions
    // 면접 전날 30분 연습은 그 안에 다시 답하기 단계가 있어서, 끝내기 전에는 여기서 권하지 않는다
    .filter((s) => s.status === 'completed' && s.answers.length && (!s.rehearsal || s.rehearsal.step === 'done'))
    .filter((s) => ago(s.createdAt) >= 0 && ago(s.createdAt) < RETRY_DAYS)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const s of recent) {
    const t = retryTarget(s);
    if (!t || !t.weak || t.latest) continue;
    const text = squash(t.first.question.text);
    // 나중에 같은 질문에 답했으면 이미 다시 답한 것이고, 전에 답한 적 있는 질문이면 3분 면접이 다시 물은 것이라 간격은 거기서 잡는다
    const asked = (x: InterviewSession) => x.answers.some((a) => squash(a.question.text) === text);
    if (sessions.some((x) => x.id !== s.id && asked(x))) continue;
    const d = ago(s.createdAt);
    return { ...t, session: s, when: d === 0 ? '오늘' : d === 1 ? '어제' : '그저께' };
  }
  return null;
}

/**
 * 다른 날 같은 질문에 답했을 때 견줄 지난 답. 이 면접보다 먼저 한 면접에서 같은 질문에 마지막으로 답한 것.
 * 오늘의 3분 면접이 전에 아쉬웠던 질문을 다시 물을 때, 결과 화면에서 지난번과 나란히 보여 준다.
 */
export function earlierAnswer(sessions: InterviewSession[], session: InterviewSession, question: { text: string }): { answer: AnswerRecord; at: string } | null {
  const text = squash(question.text);
  const before = sessions.filter((s) => s.id !== session.id && s.createdAt < session.createdAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const s of before) {
    const hit = s.answers.filter((a) => squash(a.question.text) === text && a.transcript.trim()).at(-1);
    if (hit) return { answer: hit, at: s.createdAt };
  }
  return null;
}
