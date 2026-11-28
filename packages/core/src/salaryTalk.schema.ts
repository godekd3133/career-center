import { z } from 'zod';

/** 누가 연봉 이야기를 꺼내는지 */
export const SalaryAsker = z.enum(['ceo', 'hr']);
export type SalaryAsker = z.infer<typeof SalaryAsker>;
/** 어떤 장면인지: 희망 연봉을 묻는다, 직함은 올리고 연봉은 낮춰 제안한다 */
export const SalaryScene = z.enum(['ask', 'lower']);
export type SalaryScene = z.infer<typeof SalaryScene>;
/** 면접관 대사 한 번 (AI 응답) */
export const SalaryInterviewerLine = z.object({
  line: z.string().describe('면접관이 지금 할 말. 실제 대표나 인사 담당자처럼 짧게 1~2문장'),
  ended: z.boolean().catch(false).describe('면접관이 연봉 이야기를 마무리했으면 true'),
});
export type SalaryInterviewerLine = z.infer<typeof SalaryInterviewerLine>;
/** 끝나고 보여 줄 고칠 점 (AI 응답) */
export const SalaryReview = z.object({
  headline: z.string().describe('이번 연봉 이야기를 한 문장으로, 해요체'),
  fix: z.object({
    quote: z.string().describe('고칠 점이 드러난 지원자의 말 그대로 (대화에서 복사, 한두 문장)'),
    point: z.string().describe('그 말에서 무엇을 바꾸면 좋을지 한 문장'),
    after: z.string().describe('그 말을 바꾼 예시 한두 문장. 지원자가 말하지 않은 금액은 넣지 않고 "(희망 금액)"처럼 비워 두기'),
  }),
  good: z.string().catch('').describe('실제로 잘한 점 한 줄. 없으면 빈 문자열'),
});
export type SalaryReview = z.infer<typeof SalaryReview>;
