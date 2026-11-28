import { z } from 'zod';

export const CompanyFit = z.object({
  lines: z
    .array(
      z.object({
        kind: z.enum(['makes', 'wants', 'note']).describe('makes: 회사가 무엇을 만드는지, wants: 이 직무에게 무엇을 원하는지, note: 지원자가 알아 두면 좋은 것 하나(최근 소식, 일하는 방식)'),
        text: z.string().describe('해요체 한 문장, 50자 안팎. 제공된 자료에 있는 것만'),
      }),
    )
    .describe('정확히 3줄. makes, wants, note 순서'),
  pick: z.object({
    source: z.enum(['card', 'portfolio', 'none']).describe('card: 경험 카드, portfolio: 포트폴리오 원문의 프로젝트, none: 맞는 것이 없음'),
    title: z.string().describe('card면 경험 카드 제목 그대로, portfolio면 포트폴리오 원문에 적힌 프로젝트 이름 그대로, none이면 빈 문자열'),
    why: z.string().describe('이 회사에 이게 가장 맞는 이유 한 문장, 해요체. 카드나 포트폴리오에 적힌 일만'),
  }),
  opening: z.string().describe('첫 문단에 꺼낼 이야기 한 줄. "~ 장면으로 시작해 보세요"처럼 무엇을 쓸지만 짚고, 문단을 대신 쓰지 않음. none이면 어떤 경험이 있으면 좋을지'),
  others: z
    .array(z.object({ source: z.enum(['card', 'portfolio']), title: z.string(), why: z.string().describe('한 문장') }))
    .describe('그다음으로 맞는 후보 0~2개'),
});
export type CompanyFit = z.infer<typeof CompanyFit>;
