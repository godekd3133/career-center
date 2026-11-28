import { z } from 'zod';

/** 코드 질문의 종류: 구조, 다른 방법과 비교, 다시 짠다면, 성능과 메모리, 에디터 설정 확인 */
export const CodeQuestionKind = z.enum(['structure', 'tradeoff', 'redo', 'perf', 'setting']);
export type CodeQuestionKind = z.infer<typeof CodeQuestionKind>;
export const CodeQuestions = z.object({
  questions: z.array(
    z.object({
      kind: CodeQuestionKind,
      file: z.string().describe('질문이 짚는 파일 경로. 받은 파일 경로 그대로'),
      quote: z.string().describe('그 파일에서 글자 그대로 옮긴 코드 한 줄이나 이름 (80자 안쪽). 예: "public static BattleManager Instance"'),
      question: z.string().describe('면접관이 소리 내어 묻는 말. 하나만 묻는 구어 존댓말, 60자 안팎. 클래스와 함수 이름은 코드 그대로'),
      intent: z.string().describe('이 질문으로 확인하려는 것 한 문장'),
    }),
  ),
});
export type CodeQuestions = z.infer<typeof CodeQuestions>;
