import type { AnswerFeedback, CompanyInsight, InterviewQuestion } from './schemas.ts';
import { trustedFeedback, type AnswerRecord, type InterviewSession } from './types.ts';
import { firstAttempts } from './retry.ts';
import type { Goal } from './journey.ts';
import { goalLetterText } from './form.ts';

/**
 * 내 자소서 문장에서 나온 면접 질문 (목표의 docFollowUps).
 * 자소서 화면의 문항마다, 오늘 화면과 목표 화면의 "면접 준비" 줄에서 같은 질문을 짚고, 하나만 골라 바로 말로 답하게 한다.
 */

export type LetterFollowUp = NonNullable<Goal['docFollowUps']>[number];

const squash = (t: string) => t.replace(/[\s"'“”‘’.,]/g, '');

/** 자소서 문장에서 나온 질문을 면접 질문으로 */
export function letterQuestion(x: LetterFollowUp, i: number): InterviewQuestion {
  return {
    id: `doc${i + 1}`,
    text: x.question,
    category: 'experience',
    intent: `서류에 쓴 "${x.sentence.slice(0, 40)}"를 확인하는 질문`,
    traitsProbed: [],
    timeLimitSec: 90,
    fromPastQuestion: false,
    basis: '내 자소서 문장에서 나온 질문이에요',
    askedBy: null,
  };
}

/** 회사 알아보기 전에 자소서 질문 하나만 답할 때 쓰는 회사 정보 */
export const LETTER_INSIGHT: CompanyInsight = {
  companySummary: '내 자소서에 쓴 문장을 면접관처럼 물어보는 연습이에요.',
  recentNews: [],
  talentTraits: [],
  roleExpectations: [],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

/** 이 글(자소서 문항 하나의 답)에 들어 있는 문장에서 나온 질문들 */
export function followUpsIn(goal: Pick<Goal, 'docFollowUps'>, text: string): { item: LetterFollowUp; index: number }[] {
  const body = squash(text);
  return (goal.docFollowUps ?? []).map((item, index) => ({ item, index })).filter(({ item }) => squash(item.sentence).length >= 4 && body.includes(squash(item.sentence)));
}

/** 이 목표의 면접 연습에서 이미 답한 질문인지 */
export function answeredIn(sessions: InterviewSession[], goalId: string, question: string): boolean {
  const q = squash(question);
  return sessions.some((s) => s.goalId === goalId && s.answers.some((a) => squash(a.question.text) === q && a.transcript.trim()));
}

export interface LetterNext {
  item: LetterFollowUp;
  index: number;
  /** 이 목표의 자소서 질문 중 답한 것과 모두 */
  answered: number;
  total: number;
}

/** 아직 말로 답하지 않은 자소서 질문 중 첫 번째. 다 답했거나 질문이 없으면 null */
export function nextLetterQuestion(goal: Pick<Goal, 'id' | 'docFollowUps' | 'formRewrite' | 'submittedLetter'>, sessions: InterviewSession[]): LetterNext | null {
  const list = goal.docFollowUps ?? [];
  if (!list.length || !goalLetterText(goal)) return null;
  const done = list.map((x) => answeredIn(sessions, goal.id, x.question));
  const index = done.indexOf(false);
  if (index < 0) return null;
  return { item: list[index], index, answered: done.filter(Boolean).length, total: list.length };
}

/**
 * 화면 문장에 넣을 자소서 문장. 길면 면접관이 먼저 집을 숫자가 있는 곳부터 짧게 자른다.
 * 숫자가 없으면 앞부분. 어절 단위로 자르고 잘린 쪽에 말줄임표를 붙인다.
 */
export function letterQuote(sentence: string, max = 24): string {
  const t = sentence.trim().replace(/[.。]+$/, '');
  if (t.length <= max) return t;
  const words = t.split(/\s+/);
  const hit = words.findIndex((w) => /\d/.test(w));
  const from = hit > 0 ? hit - 1 : 0;
  let out = '';
  let to = from;
  for (; to < words.length; to++) {
    const next = out ? `${out} ${words[to]}` : words[to];
    if (next.length > max && out) break;
    out = next;
  }
  return `${from > 0 ? '…' : ''}${out}${to < words.length ? '…' : ''}`;
}

export interface DocMismatch {
  /** 몇 번째 질문인지 (1부터) */
  n: number;
  first: AnswerRecord;
  /** 내 서류에 적힌 것과 내가 한 말이 다른 곳 */
  issues: AnswerFeedback['consistencyIssues'];
  /** 외운 글처럼 들렸다면 그 이유, 아니면 빈 문자열 */
  memorized: string;
  /** 이 결과 안에서 다시 답한 마지막 답. 없으면 null */
  latest: AnswerRecord | null;
  /** 다시 답한 답에서는 서류와 맞고 외운 말투도 아니었는지 */
  fixed: boolean;
}

/**
 * 결과 화면 맨 위에 모을 "내 서류와 다르게 말한 곳"과 "외운 글처럼 들린 답". 첫 시도의 평가만 본다.
 * "이 평가 틀렸어요"를 누른 답은 뺀다.
 */
export function docMismatches(session: InterviewSession): DocMismatch[] {
  return firstAttempts(session).flatMap((first, i) => {
    const fb = trustedFeedback(first);
    if (!fb) return [];
    const memorized = fb.spokenStyle?.soundsMemorized ? fb.spokenStyle.comment.trim() || '외운 글을 읽는 것처럼 들렸어요.' : '';
    const issues = fb.consistencyIssues ?? [];
    if (!issues.length && !memorized) return [];
    const later = session.answers.filter((a) => a.questionId === first.questionId && a !== first);
    const latest = later.at(-1) ?? null;
    const latestFb = latest ? trustedFeedback(latest) : undefined;
    const fixed = !!latestFb && !latestFb.consistencyIssues?.length && !latestFb.spokenStyle?.soundsMemorized;
    return [{ n: i + 1, first, issues, memorized, latest, fixed }];
  });
}
