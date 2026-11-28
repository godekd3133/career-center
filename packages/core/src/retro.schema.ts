import { z } from 'zod';

export const RetroQuestions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().describe('햄스터가 지원자에게 묻는 짧은 질문 하나. 친근한 해요체, 40자 안팎'),
        about: z.string().describe('이 질문을 고른 이유가 된 앱 기록 한 줄 (예: "1차 면접 복기에서 아쉬웠다고 한 질문")'),
        suggestions: z.array(z.string()).describe('눌러서 바로 답할 수 있는 짧은 보기 0~3개. 지원자 기록에 있는 말로만'),
      }),
    )
    .describe('3~5개, 묻는 순서대로'),
});
export type RetroQuestions = z.infer<typeof RetroQuestions>;
export const RetroReport = z.object({
  headline: z.string().describe('이번 지원을 한 문장으로. 점수나 평가 말투 없이'),
  gaps: z
    .array(
      z.object({
        practiced: z.string().describe('연습에서 한 것 (앱 기록에 있는 것만)'),
        real: z.string().describe('실제 전형에서 일어난 것'),
        realQuote: z.string().describe('실제 전형 이야기를 지원자가 쓴 말 그대로 옮긴 구절 (복기나 대화 답에서). 없으면 빈 문자열'),
        lesson: z.string().describe('여기서 배울 것 한 문장'),
      }),
    )
    .describe('연습과 실제의 차이 1~3개. 기록이나 대화에 나온 것만'),
  worked: z.array(z.string()).describe('연습이 실제로 통한 부분 0~3개. 지원자가 말한 것만'),
  takeaways: z
    .array(
      z.object({
        title: z.string().describe('다음 지원에 가져갈 것. 행동이 드러나는 짧은 문장'),
        how: z.string().describe('다음 공고에서 어떻게 할지 한두 문장'),
      }),
    )
    .describe('정확히 3개, 중요한 순서'),
  nextQuestions: z
    .array(
      z.object({
        question: z.string().describe('다음 공고 면접에서 바로 연습할 질문'),
        why: z.string().describe('이번 지원의 어떤 일 때문에 이 질문인지 한 문장'),
      }),
    )
    .describe('2~3개'),
  closing: z.string().describe('햄스터가 건네는 마지막 한마디. 짧게'),
});
export type RetroReport = z.infer<typeof RetroReport>;
