import { z } from 'zod';
import { GROUP_QUESTIONS, GROUP_MEMBERS } from './groupInterview.ts';

export const GroupStyle = z.enum(['short', 'numbers', 'plain', 'long']);
export type GroupStyle = z.infer<typeof GroupStyle>;
/** 질문과 AI 지원자 답 (AI 응답) */
export const GroupSetup = z.object({
  questions: z
    .array(
      z.object({
        text: z.string().describe('면접관이 다섯 명에게 똑같이 묻는 인성 질문 한 문장, 40자 안팎'),
        intent: z.string().catch('').describe('이 질문으로 보려는 것 한 문장'),
      }),
    )
    .describe(`인성 질문 ${GROUP_QUESTIONS}개`),
  members: z
    .array(
      z.object({
        name: z.string().describe('지원자 A, 지원자 B처럼 받은 이름 그대로'),
        intro: z.string().catch('').describe('어떤 지원자인지 15자 안팎 (예: "물류센터 2년, 지게차 자격")'),
        answers: z.array(z.string()).describe('질문마다 이 지원자가 하는 답, 질문 순서대로'),
        closing: z.string().catch('').describe('"마지막으로 하고 싶은 말"에 손을 들면 그 말, 안 들면 빈 문자열'),
      }),
    )
    .describe(`AI 지원자 ${GROUP_MEMBERS}명`),
});
export type GroupSetup = z.infer<typeof GroupSetup>;
/** 끝난 뒤 돌아보기 (AI 응답) */
export const GroupReview = z.object({
  heard: z.string().describe('면접관 자리에서 내 답들이 다른 지원자 사이에서 어떻게 들렸을지 한두 문장'),
  fix: z.string().describe('다음에 고칠 점 딱 하나, 내 말을 따옴표로 짚어 한 문장'),
  example: z.string().describe('그 점을 고쳐 따라 할 예시 한두 문장. 내가 말한 사실만, 모르는 건 괄호 빈칸'),
  bestLine: z.string().catch('').describe('내 답에서 가장 괜찮았던 말을 글자 그대로. 없으면 빈 문자열'),
});
export type GroupReview = z.infer<typeof GroupReview>;
