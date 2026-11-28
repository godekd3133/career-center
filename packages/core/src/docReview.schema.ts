import { z } from 'zod';

export const DocReviewKind = z.enum(['required', 'preferred', 'trait', 'duty']);
export type DocReviewKind = z.infer<typeof DocReviewKind>;
export const DocReview = z.object({
  lessShown: z
    .array(
      z.object({
        point: z.string().describe('회사가 보려 한 것 한 줄. 취준생이 알아듣는 말로 25자 안팎 (예: "숫자로 성과를 확인해 본 경험")'),
        kind: DocReviewKind.describe('required: 자격요건, preferred: 우대사항, trait: 인재상, duty: 하는 일'),
        postingQuote: z.string().describe('이것이 적힌 공고나 인재상 문장을 그대로 복사'),
        myQuote: z.string().describe('내 글에서 이것과 가장 가까운 문장을 그대로 복사. 전혀 없으면 빈 문자열'),
        note: z.string().describe('내 글에서 어떻게 덜 보였는지 한두 문장. 해요체, 탓하지 않는 말투'),
      }),
    )
    .describe('공고와 비교해 내 글에서 덜 보였을 것 1~3개, 중요한 순서'),
  wellShown: z.array(z.string()).describe('내 글에 잘 드러난 것 0~2개. 짧은 한 줄씩, 내 글에 실제로 있는 것만'),
  nextChange: z.object({
    title: z.string().describe('다음 지원에서 바꿀 것 하나. 행동이 드러나는 짧은 문장 (예: "경험마다 결과를 한 줄씩 붙이기")'),
    how: z.string().describe('어떻게 바꿀지 한두 문장. 내 글에 있는 경험으로만'),
    needsExperience: z.boolean().describe('글을 고쳐서는 안 되고 꺼낼 경험부터 찾아야 하면 true'),
  }),
});
export type DocReview = z.infer<typeof DocReview>;
