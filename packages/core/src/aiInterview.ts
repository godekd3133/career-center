import type { InterviewQuestion } from './schemas.ts';
import { aiAnswerSec } from './interviewTiming.ts';

/**
 * AI 면접 형식: 화면 속 AI가 정해진 질문 묶음을 묻고, 준비 시간 30초 뒤 정해진 답 시간 안에 답한다.
 * 질문 묶음은 자기소개, 상황 판단, 가치관 고르기(둘 중 하나를 고르고 이유), 질문이 많으면 짧은 성격 질문.
 * 특정 회사 상표 대신 일반 이름 "AI 면접"으로 부른다.
 */

export type AiQuestionKind = 'intro' | 'situation' | 'values' | 'personality';

export const AI_KIND_LABEL: Record<AiQuestionKind, string> = {
  intro: '자기소개',
  situation: '상황 판단',
  values: '가치관 고르기',
  personality: '성격 질문',
};

export interface AiInterviewMix {
  intro: number;
  situation: number;
  values: number;
  personality: number;
}

/** 질문 수에 맞춘 묶음. 자기소개 하나, 나머지는 상황 판단과 가치관 고르기를 반씩, 6개 이상이면 성격 질문을 셋에 하나꼴로 */
export function aiInterviewMix(count: number): AiInterviewMix {
  const n = Math.max(1, Math.round(count));
  if (n === 1) return { intro: 1, situation: 0, values: 0, personality: 0 };
  const personality = n >= 6 ? Math.floor((n - 1) / 3) : 0;
  const rest = n - 1 - personality;
  return { intro: 1, situation: Math.ceil(rest / 2), values: Math.floor(rest / 2), personality };
}

/** 질문이 어느 칸인지. 두 선택지가 있으면 가치관 고르기 */
export function aiQuestionKind(q: Pick<InterviewQuestion, 'category' | 'choices'>): AiQuestionKind {
  if (q.choices && q.choices.length === 2) return 'values';
  if (q.category === 'intro') return 'intro';
  if (q.category === 'situation') return 'situation';
  return 'personality';
}

/** 칸마다 답 시간: 자기소개와 성격 질문은 60초, 상황 판단 90초, 가치관 고르기 60초 */
const KIND_SEC: Record<AiQuestionKind, number> = { intro: 60, situation: 90, values: 60, personality: 60 };

/**
 * AI가 만든 질문을 AI 면접 규칙에 맞춘다.
 * - 선택지는 비지 않은 두 개만 남기고, 아니면 버린다
 * - 답 시간은 칸마다 정한 값으로 (60~90초)
 * - 자기소개가 있으면 맨 앞으로
 */
export function fitAiQuestions<Q extends InterviewQuestion>(questions: Q[]): Q[] {
  const fixed = questions.map((q) => {
    const choices = (q.choices ?? []).map((c) => c.trim()).filter(Boolean);
    const two = choices.length === 2 && choices[0] !== choices[1] ? choices : null;
    const next = { ...q, choices: two };
    return { ...next, timeLimitSec: aiAnswerSec(KIND_SEC[aiQuestionKind(next)]) };
  });
  const intro = fixed.findIndex((q) => aiQuestionKind(q) === 'intro');
  if (intro > 0) fixed.unshift(...fixed.splice(intro, 1));
  return fixed;
}
