import { z } from 'zod';

export const GapAnswer = z.object({
  question: z.string().describe('면접관이 공백기를 처음 물을 때 실제로 할 법한 말 한 문장. 존댓말, 50자 안팎'),
  draft: z
    .string()
    .describe('지원자가 첫 질문에 30초 안팎(한글 120~170자)으로 할 답. 지원자가 말한 사실만 쓰고, 모르는 곳은 "(채울 것)" 괄호 빈칸. 말하듯 쉬운 합니다체 3~4문장'),
  followUps: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().describe('그 답을 들은 면접관이 이어서 되물을 말 한 문장. 존댓말'),
        intent: z.string().describe('면접관이 이 되물음으로 정말 걱정하는 것 한 문장, 해요체'),
        direction: z.array(z.string()).describe('답의 방향 2개. 순서대로 말하면 되게, 해요체. 지원자가 말한 사실만 쓰고 채울 곳은 비워 둔다'),
      }),
    )
    .describe('되물음 2~3개. 실제로 나올 가능성이 높은 순서'),
});
export type GapAnswer = z.infer<typeof GapAnswer>;
