import { z } from 'zod';

/** 질문 종류: 사용자가 먼저 할 일, 고른 이유와 다른 안, 확인했는지, 개발자에게 넘기기 */
export const ScreenQuestionKind = z.enum(['first', 'choice', 'check', 'handoff']);
export type ScreenQuestionKind = z.infer<typeof ScreenQuestionKind>;
export const ScreenQuestions = z.object({
  screens: z.array(
    z.object({
      screen: z.number().describe('화면 번호 (1부터)'),
      seen: z.string().describe('그 화면에 실제로 보이는 것 한두 문장: 화면 구조, 주요 요소와 위치, 눈에 띄는 선택. 보이지 않는 것은 쓰지 않음'),
    }),
  ),
  questions: z.array(
    z.object({
      screen: z.number().describe('질문이 짚는 화면 번호 (1부터)'),
      element: z.string().describe('그 화면에서 짚는 요소, 15자 안팎 (예: "홈 상단 카드 목록", "하단 기록 버튼")'),
      kind: ScreenQuestionKind,
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type ScreenQuestions = z.infer<typeof ScreenQuestions>;
