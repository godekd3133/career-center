import { z } from 'zod';

/** AI가 만드는 발표 주제 한 묶음: 주제, 상황, 짧은 자료, 무엇을 내놓아야 하는지 */
export const PtTopic = z.object({
  title: z.string().describe('발표 주제 한 문장 (예: "신규 생산라인 불량률을 6개월 안에 절반으로 줄이는 방안")'),
  situation: z.string().describe('지원자가 놓인 상황 두세 문장. 이 회사와 직무에서 실제로 있을 법한 일'),
  materials: z.array(z.string()).describe('발표에 쓸 짧은 자료 3~5개. 숫자나 사실 한 줄씩 (예: "지난 분기 불량률 4.2%, 업계 평균 2.5%")'),
  ask: z.string().describe('발표에서 내놓아야 할 것 한 문장 (예: "원인과 개선 방안, 실행 일정을 제안해 주세요")'),
});
export type PtTopic = z.infer<typeof PtTopic>;
/** 발표를 듣고 면접관이 물을 질의응답 질문 */
export const PtQna = z.object({
  questions: z.array(z.string()).describe('발표 내용을 파고드는 질문 3~4개. 한 질문에 하나만'),
});
export type PtQna = z.infer<typeof PtQna>;
