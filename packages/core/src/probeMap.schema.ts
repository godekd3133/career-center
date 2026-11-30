import { z } from 'zod';
import { PROBE_KINDS } from './probeMap.ts';

export const ProbeMapAi = z.object({
  probes: z
    .array(
      z.object({
        quote: z.string().describe('지원자 자소서의 문장을 그대로 복사'),
        kind: z.enum(PROBE_KINDS).describe('number: 출처 없는 숫자나 흐린 양, mismatch: 같은 것을 센 숫자가 이력서나 경험 카드에 다르게 적힘, bigWord: 큰 말, we: 내 몫이 흐린 "우리", thin: 공고 자격요건과 이어지는데 얇음'),
        mark: z.string().describe('밑줄 칠 짧은 말 (문장 안에 그대로 있는 말). 문장 전체면 빈 문자열'),
        reason: z.string().describe('면접관이 왜 여기를 파고드는지 해요체 한 문장'),
        questions: z.array(z.string()).describe('면접관이 이 문장을 보고 물을 질문 1~2개'),
      }),
    )
    .describe('찌를 곳 0~10개. 잘 쓴 글이면 적게, 없으면 빈 배열'),
});
export type ProbeMapAi = z.infer<typeof ProbeMapAi>;
