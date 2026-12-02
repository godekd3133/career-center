import type { Experience, InterviewSession } from './types.ts';
import type { InterviewQuestion } from './schemas.ts';
import { cardOfAnswer } from './recall.ts';
import { firstAttempts } from './retry.ts';

/**
 * 면접 뒤 돌아보기에서 경험으로 돌아가는 고리.
 * 약했던 답이 어느 경험 카드 이야기였는지 찾고, 무엇이 비었는지 한 가지를 고른다.
 * 그 경험을 대화로 더 꺼내면 카드가 채워지고, 다음 서류와 면접이 그 카드로 다시 나온다.
 *
 * 무엇이 비었는지는 지금은 채점표 숫자로 고른다. 나중에 AI(Decision AI)로 바꿀 자리는 gapOf 하나다.
 */

/** 답에서 비었던 것: 내가 한 일, 결과 숫자나 장면, 판단 이유, 상황부터 결과까지의 흐름 */
export type ExperienceGap = 'myPart' | 'result' | 'reasoning' | 'story';

export interface ExperienceLoopPick {
  /** 그 답이 이야기한 경험 카드. 맞는 카드가 없으면 null (대화로 새 카드를 만든다) */
  card: Experience | null;
  /** 다시 답할 때 찾는 질문 id */
  questionId: string;
  /** 이 결과 안에서 이미 다시 답했는지 */
  retried: boolean;
  /** 몇 번째로 답한 질문인지 (1부터, 결과 화면의 질문 번호) */
  n: number;
  question: string;
  /** 다시 답할 때 그대로 쓰는 질문 */
  q: InterviewQuestion;
  gap: ExperienceGap;
  contentScore: number;
}

/** 이보다 낮으면 약한 답으로 본다 */
const WEAK_SCORE = 70;

/** 경험을 말하는 질문인지. 자기소개와 지원 동기, 기술 지식 질문은 경험 카드로 고칠 일이 아니라 뺀다 */
const STORY_CATEGORIES = new Set(['experience', 'situation', 'culture', 'past']);

/** 흔해서 어느 카드에나 나올 말 */
const LOOP_COMMON = new Set(['경험', '고객', '팀원', '저는', '제가', '했어요', '했습니다', '있었어요', '만들었어요', '정리했어요', '보고', '주고', '하는', '하고', '그래서', '처음']);

/** 카드 본문(상황, 한 일, 결과)에서 그 카드만의 낱말. 조사를 떼려고 두 글자 앞부분도 함께 본다 */
function bodyWords(c: Experience): string[] {
  return [...new Set(`${c.situation} ${c.action} ${c.result}`.split(/[\s,.()"'“”‘’]+/).filter((w) => w.length >= 3 && !LOOP_COMMON.has(w)).map((w) => w.slice(0, Math.max(2, w.length - 1))))];
}

/**
 * 답과 질문이 이야기하는 경험 카드. 답에 카드 이름이 나오면 그 카드(recall.ts cardOfAnswer),
 * 아니면 질문이 짚은 서류 구절과 답에서 카드 본문 낱말이 둘 넘게 겹치는 카드 중 가장 많이 겹친 것
 */
export function cardOfLoopAnswer(a: Pick<InterviewSession['answers'][number], 'transcript' | 'question'>, cards: Experience[]): Experience | null {
  const named = cardOfAnswer(a.transcript, cards);
  if (named) return named;
  const text = `${a.question.text} ${a.question.docQuote ?? ''} ${a.transcript}`;
  let best: { c: Experience; n: number } | null = null;
  for (const c of cards) {
    const n = bodyWords(c).filter((w) => text.includes(w)).length;
    if (n >= 2 && (!best || n > best.n)) best = { c, n };
  }
  return best?.c ?? null;
}

function gapOf(a: InterviewSession['answers'][number]): ExperienceGap | null {
  const f = a.feedback;
  if (!f) return null;
  const r = f.contentRubric;
  if (r) {
    // 가장 낮은 칸 하나. 같으면 내 몫, 결과, 이유 순서 (면접관이 먼저 묻는 순서)
    const order: [ExperienceGap, number][] = [
      ['myPart', r.myPart],
      ['result', r.result],
      ['reasoning', r.reasoning],
    ];
    const low = order.reduce((m, x) => (x[1] < m[1] ? x : m));
    if (low[1] <= 1) return low[0];
  }
  if (!f.structure.hasResult) return 'result';
  if (!f.structure.hasAction) return 'myPart';
  if (f.contentScore < WEAK_SCORE) return 'story';
  return null;
}

/**
 * 이번 면접에서 경험으로 돌아가 고칠 답 하나. 경험 카드와 이어진 약한 답을 먼저,
 * 그다음 카드가 없는 약한 경험 답(새 카드를 만들 자리). 고칠 답이 없으면 null
 */
export function experienceLoopPick(session: Pick<InterviewSession, 'answers'>, cards: Experience[]): ExperienceLoopPick | null {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const a of session.answers) {
    if (a.question.followUp) continue;
    if (!seen.has(a.questionId)) {
      seen.add(a.questionId);
      order.push(a.questionId);
    }
  }
  const picks: ExperienceLoopPick[] = [];
  // 다시 답한 것은 고른 뒤 고쳐 본 답이라, 고칠 답은 첫 시도에서만 고른다
  for (const a of firstAttempts(session)) {
    if (a.question.followUp || !a.transcript.trim() || a.feedbackDisputed) continue;
    if (!STORY_CATEGORIES.has(a.question.category)) continue;
    const gap = gapOf(a);
    if (!gap) continue;
    picks.push({
      card: cardOfLoopAnswer(a, cards),
      questionId: a.questionId,
      retried: session.answers.some((b) => b.questionId === a.questionId && b !== a && b.transcript.trim()),
      n: order.indexOf(a.questionId) + 1,
      question: a.question.text,
      q: { id: a.question.id, text: a.question.text, category: a.question.category, intent: a.question.intent, traitsProbed: a.question.traitsProbed, timeLimitSec: a.question.timeLimitSec, fromPastQuestion: a.question.fromPastQuestion, basis: a.question.basis, askedBy: null },
      gap,
      contentScore: a.feedback?.contentScore ?? 0,
    });
  }
  if (!picks.length) return null;
  picks.sort((x, y) => Number(!x.card) - Number(!y.card) || x.contentScore - y.contentScore);
  return picks[0]!;
}

/** 무엇이 비었는지 사용자에게 보여 줄 한 줄 */
export const EXPERIENCE_GAP_LINE: Record<ExperienceGap, string> = {
  myPart: '내가 직접 한 일이 흐렸어요',
  result: '결과가 숫자나 장면으로 남지 않았어요',
  reasoning: '왜 그렇게 판단했는지가 빠졌어요',
  story: '상황부터 결과까지 이야기가 이어지지 않았어요',
};

/** 경험 대화에 넘기는 첫 요청. 이 경험에서 빈 것부터 묻게 한다 */
export function experienceLoopFocus(pick: Pick<ExperienceLoopPick, 'card' | 'question' | 'gap'>): string {
  const ask: Record<ExperienceGap, string> = {
    myPart: '여럿이 한 일 가운데 제가 직접 맡은 몫',
    result: '결과가 무엇이 달라졌는지 숫자나 장면',
    reasoning: '그때 무엇을 보고 왜 그렇게 정했는지',
    story: '상황, 내가 한 일, 결과를 차례로',
  };
  const about = pick.card ? `'${pick.card.title}' 경험으로` : '경험으로';
  return `모의면접에서 "${pick.question.slice(0, 80)}" 질문에 ${about} 답했는데 약했어요. ${ask[pick.gap]}부터 물어 주세요.`;
}
