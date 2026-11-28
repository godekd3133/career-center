import { z } from 'zod';

/** 넘어진 곳의 종류. 정해 둔 종류라 여러 면접에 걸쳐 같은 데서 넘어지는지 셀 수 있다 */
export const DebriefSlip = z.enum(['long', 'vague', 'noNumber', 'ourNotMine', 'defensive', 'dodge', 'memorized', 'offTarget', 'ok']);
export type DebriefSlip = z.infer<typeof DebriefSlip>;
export const DebriefReview = z.object({
  items: z.array(
    z.object({
      question: z.string().describe('면접관이 한 질문. 지원자가 말한 그대로에 가깝게, 한 문장'),
      said: z.string().describe('지원자가 그 질문에 했다고 말한 답. 지원자 말투와 단어를 그대로 살려 두세 문장 안쪽으로 줄인 것. 새 사실을 더하지 않음'),
      quote: z.string().describe('지원자가 털어놓은 말에서 글자 그대로 옮긴 핵심 구절 40자 안쪽. 답을 말하지 않았으면 빈 문자열'),
      slip: DebriefSlip,
      heard: z.string().describe('면접관에게 이 답이 이렇게 들렸을 가능성 한 문장. 잘 답했으면 왜 좋게 들렸을지'),
      next: z.string().describe('다음에 같은 질문을 받으면 할 첫 한두 문장. 지원자가 말한 사실만 쓰고, 말하지 않은 숫자나 이유는 "(처음 목표)"처럼 괄호로 비워 둠. 잘 답했으면 빈 문자열'),
      followUp: z.string().describe('면접관이 이 답에 이어서 물었을 법한 되물음 하나. 없으면 빈 문자열'),
    }),
  ),
  pattern: z.string().describe('이번 면접 여러 답에 되풀이된 것 한 문장. 두 답 이상에서 같은 모양일 때만, 아니면 빈 문자열'),
});
export type DebriefReview = z.infer<typeof DebriefReview>;
