import { z } from 'zod';

export const LetterImport = z.object({
  letters: z
    .array(
      z.object({
        company: z.string().describe('이 답을 낸 회사 이름. 글에 적혀 있지 않으면 빈 문자열'),
        question: z.string().describe('문항. 글에 적힌 문항을 그대로, 문항이 안 보이면 답 내용으로 짐작한 짧은 문항 (예: "지원 동기")'),
        answerStart: z.string().describe('답의 첫 문장을 붙여 넣은 글에서 그대로 복사 (20자 안팎)'),
        answerEnd: z.string().describe('답의 마지막 문장을 붙여 넣은 글에서 그대로 복사 (20자 안팎)'),
      }),
    )
    .describe('자기소개서 부분을 회사와 문항별 답으로 나눈 것. 글에 나오는 순서대로. 이력서와 포트폴리오는 넣지 않는다'),
  cards: z
    .array(
      z.object({
        title: z.string().describe('경험 이름 한 줄, 25자 안팎 (예: "카페 아르바이트 재고 정리 방식 바꾸기")'),
        org: z.string().describe('어디서 (학교, 동아리, 회사, 가게). 글에 없으면 빈 문자열'),
        period: z.string().describe('언제. 글에 적힌 대로, 없으면 빈 문자열'),
        situation: z.string().describe('어떤 상황이었는지 1~2문장. 글에 적힌 것만'),
        action: z.string().describe('내가 한 일 1~3문장. 글에 적힌 것만'),
        result: z.string().describe('결과 1~2문장. 글에 적힌 결과만, 없으면 빈 문자열'),
        skills: z.array(z.string()).describe('글에 나온 기술이나 도구 이름. 없으면 빈 배열'),
        quotes: z.array(z.string()).describe('이 경험이 나온 문장을 붙여 넣은 글에서 그대로 복사, 1~3개'),
        companies: z.array(z.string()).describe('이 경험을 쓴 자소서의 회사 이름들 (letters의 company 그대로)'),
        sameAs: z.string().describe('지원자의 기존 경험 카드와 같은 경험이면 그 카드 제목을 목록에서 그대로. 아니면 빈 문자열'),
      }),
    )
    .describe('이력서, 포트폴리오, 자소서에 실제로 나온 경험. 같은 경험이 여러 서류에 나오면 하나로 묶기'),
});
export type LetterImport = z.infer<typeof LetterImport>;
