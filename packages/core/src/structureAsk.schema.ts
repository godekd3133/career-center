import { z } from 'zod';

/** 구조 질문의 종류: 왜 이쪽을 참조하는지, 다른 방법이면, 바꿔야 한다면 */
export const StructureQuestionKind = z.enum(['why', 'alternative', 'change']);
export type StructureQuestionKind = z.infer<typeof StructureQuestionKind>;
export const StructureQuestions = z.object({
  questions: z.array(
    z.object({
      kind: StructureQuestionKind,
      from: z.string().describe('질문이 짚는 화살표의 시작 클래스. 지원자가 적은 이름 그대로'),
      to: z.string().describe('그 화살표가 가리키는 클래스. 지원자가 적은 이름 그대로'),
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎. 클래스 이름은 적은 그대로'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type StructureQuestions = z.infer<typeof StructureQuestions>;
