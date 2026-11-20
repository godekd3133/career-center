import { sizeHint } from './jobs.ts';

/**
 * 공기업, 공공기관 2차 인성면접과 토론 면접.
 * 질문을 어떻게 만들지는 AI 프롬프트가 정하고, 여기서는 공공기관인지 가리고 토론 참가자의 말하는 버릇을 고정한다.
 */

/** 회사 이름으로 공공기관(공사, 공단, 진흥원 등)인지 */
export function isPublicOrg(company: string): boolean {
  return sizeHint(company) === '공공기관';
}

/** 실제 토론 면접에서 자주 만나는 다른 지원자 셋. 참가자 순서(A, B, C)대로 하나씩 맡는다 */
export type DebateHabit = 'interrupter' | 'quiet' | 'rambler';
export const DEBATE_HABITS: readonly DebateHabit[] = ['interrupter', 'quiet', 'rambler'];

export const DEBATE_HABIT_TEXT: Record<DebateHabit, string> = {
  interrupter: '남의 말을 자주 자르고 끼어든다',
  quiet: '거의 말을 안 하고 한 문장으로 짧게 동의만 한다',
  rambler: '배경 설명을 길게 늘어놓고 결론을 말하지 않는다',
};

/** 참가자 순서로 말하는 버릇. 셋을 넘으면 돌아가며 */
export function debateHabitOf(index: number): DebateHabit {
  return DEBATE_HABITS[((index % DEBATE_HABITS.length) + DEBATE_HABITS.length) % DEBATE_HABITS.length];
}

/** 공공기관 토론 면접에 자주 나오는 결의 주제. AI가 기관 사업에 맞게 하나를 골라 다듬는다 (기출이라고 말하지 않는다) */
export const PUBLIC_DEBATE_THEMES = [
  '전기, 가스, 수도 같은 공공요금 인상',
  '공공기관 지방 이전과 2차 이전',
  '공공 서비스를 무료로 늘릴지, 쓰는 사람이 더 낼지',
  '공공기관이 가진 데이터를 모두 공개할지',
  '공공기관 채용의 지역 인재 비율',
  '노인과 디지털 약자를 위한 창구 서비스를 줄이고 앱으로 옮길지',
] as const;

/** 토론 시간. 실제 공기업 토론은 보통 20~30분이지만 연습은 짧게 */
export const DEBATE_TOTAL_SEC = 8 * 60;
/** 남은 시간이 이만큼이면 사회자가 결론을 재촉한다 */
export const DEBATE_WRAP_SEC = 2 * 60;
/** 내 말이 이만큼 길어지면 끼어드는 참가자가 말을 자른다 (토론 한 번에 한 번) */
export const DEBATE_CUT_IN_SEC = 40;
