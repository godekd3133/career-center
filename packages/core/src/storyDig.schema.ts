import { z } from 'zod';

/** 무엇을 만들지: 1분 자기소개, 어려움을 이겨 낸 경험 */
export const StoryGoal = z.enum(['intro', 'hardship']);
export type StoryGoal = z.infer<typeof StoryGoal>;
/** 다음 질문 하나 (AI 응답) */
export const StoryNext = z.object({
  question: z.string().nullable().describe('이어서 물을 짧은 질문 한 문장, 25자 안팎. 1분 답을 만들 만큼 들었으면 null'),
});
export type StoryNext = z.infer<typeof StoryNext>;
/** 1분 답과 경험 카드 (AI 응답) */
export const StoryDraft = z.object({
  answer: z.string().describe('지원자가 말한 사실만으로 만든 1분 면접 답. 말하듯 쓴 4~6문장, 300자 안팎'),
  why: z.string().describe('이 일이 왜 면접에서 말해도 되는 일인지 한 줄. "그거 면접에서 말해도 되는 일이에요"처럼 시작'),
  title: z.string().catch('').describe('경험 카드 제목, 20자 안팎 (예: "체결기 센서 커넥터 먼저 고치기")'),
  org: z.string().catch('').describe('어디서 한 일인지 지원자가 말한 그대로 (예: "자동차 부품 협력업체"). 안 말했으면 빈 문자열'),
  situation: z.string().catch('').describe('어떤 상황이었는지 한두 문장'),
  action: z.string().catch('').describe('내가 한 일 한두 문장'),
  result: z.string().catch('').describe('그 뒤로 달라진 것 한 문장. 안 말했으면 "(채울 것)"'),
});
export type StoryDraft = z.infer<typeof StoryDraft>;
