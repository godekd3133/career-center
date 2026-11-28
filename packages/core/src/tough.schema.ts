import { z } from 'zod';

export const ToughKind = z.enum(['gap', 'contract-end', 'short-tenure', 'major-change', 'job-hops', 'grades', 'career-change', 'posting-gap', 'leaving-reason', 'title-role', 'seniority-depth', 'sales-pressure', 'work-conditions', 'other']);
export type ToughKind = z.infer<typeof ToughKind>;
export const ToughQuestions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        kind: ToughKind.catch('other').describe('gap 공백기, contract-end 계약 만료, short-tenure 짧은 근무, major-change 전공과 다른 직무, job-hops 잦은 이직, grades 학점, career-change 다른 직무 지원 이유, posting-gap 공고 요건에 비해 비는 경험, leaving-reason 지금 회사를 떠나려는 이유, title-role 직함과 실제로 한 역할이 다름, seniority-depth 연차에 비해 비는 경험, sales-pressure 실적 미달이나 거래처 조건과 갈등 같은 영업 현장 질문, work-conditions 지방 발령이나 주말 근무나 출장이나 교대나 회식 같은 근무 조건, other 이력 속 일을 파고드는 질문'),
        text: z.string().describe('면접관이 실제로 물을 법한 질문 한 문장. 존댓말, 60자 안팎'),
        fromRecord: z.string().describe('이 질문이 나오게 된 내 이력 속 말을 [내 이력]에서 그대로 복사 (예: "생산관리 계약직 (2025.11 ~ 2026.06)")'),
        why: z.string().describe('사용자에게 보여 줄 한 줄. 왜 이 질문이 나올지 해요체로 (예: "계약이 8개월에서 끝나서 이유를 물을 수 있어요")'),
        intent: z.string().describe('면접관이 이 질문으로 정말 알고 싶은 것 한두 문장, 해요체'),
        direction: z.array(z.string()).describe('답의 방향 2~3개. 순서대로 말하면 되게. 사실을 짧게, 배운 점, 지금 지원과 잇기'),
        avoid: z.string().catch('').describe('피하면 좋은 답 한 줄 (예: "회사 탓만 하는 말"). 없으면 빈 문자열'),
      }),
    )
    .describe('이력에 실제로 있는 일에서만 3~5개. 받을 가능성이 높은 순서'),
});
export type ToughQuestions = z.infer<typeof ToughQuestions>;
