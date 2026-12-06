import { z } from 'zod';

/**
 * 공고 맞춤 포트폴리오 (AI가 내는 값). 사용자의 최신 손 포트폴리오(모두투어 채널, 제휴영업) 모양을 따른다.
 * 표지 주장과 숫자 3개, 지원동기, 이 직무가 하는 일, 요건 대응표, 사례 한 장씩, 입사 후 1년.
 */
export const PortfolioDraft = z.object({
  claim: z.string().describe('표지 한 줄 주장. 이 직무에서 내가 할 일을 습니다체 한 문장, 30자 안팎. 예 모양: "제휴처의 숫자에서 다음 프로모션을 찾습니다"'),
  keyNumbers: z
    .array(
      z.object({
        value: z.string().describe('경험 자료에 적힌 숫자 그대로 (예: "82.3%", "23,492건")'),
        label: z.string().describe('그 숫자가 무엇인지 공고의 말로, 15자 안팎 (예: "파트너 맞춤 제안 성공률")'),
        caseNo: z.number().int().describe('이 숫자가 나온 cases의 번호(1부터)'),
      }),
    )
    .describe('표지 숫자 카드. 경험 자료에 있는 숫자 중 공고와 가장 가까운 것 최대 3개. 없으면 빈 배열'),
  motive: z.object({
    facts: z
      .array(
        z.object({
          value: z.string().describe('회사 자료에 적힌 숫자 그대로'),
          label: z.string().describe('그 숫자가 무엇인지 15자 안팎'),
          source: z.string().describe('회사 자료에 적힌 출처 이름 그대로'),
        }),
      )
      .describe('회사 자료에 출처와 함께 적힌 숫자 2~4개. 출처가 없으면 넣지 말고 빈 배열'),
    text: z.string().describe('지원동기 2~3문장, 습니다체. 회사 숫자나 소식에서 회사가 할 일을 짚고, 그 일이 내가 해 온 일과 이어진다고 쓴다'),
  }),
  tasks: z
    .array(
      z.object({
        task: z.string().describe('공고에 적힌 이 직무의 주요 업무, 20자 안팎 명사형'),
        mine: z.string().describe('그 업무와 이어지는 내 경험 한 줄, 명사형으로 끝냄. 경험 자료에 있는 일만'),
        number: z.string().describe('그 경험의 숫자 하나, 자료에 적힌 그대로. 없으면 빈 문자열'),
      }),
    )
    .describe('공고의 주요 업무 3개와 내 경험'),
  requirements: z
    .array(
      z.object({
        kind: z.enum(['주요업무', '핵심역량', '인재상']),
        need: z.string().describe('공고나 회사 자료에 적힌 요구, 25자 안팎'),
        mine: z.string().describe('그 요구에 맞는 내 경험 한 줄, 명사형. 없으면 빈 문자열'),
        caseNo: z.number().int().describe('그 경험이 들어간 cases 번호(1부터). 없으면 0'),
      }),
    )
    .describe('요건 대응표 4~8줄'),
  cases: z
    .array(
      z.object({
        cardId: z.string().describe('[경험 목록]의 id 그대로'),
        title: z.string().describe('결과를 말하는 습니다체 한 문장. 한 일과 결과를 쉼표 하나로 나눠도 된다. 예 모양: "제안 방식을 바꾸자, 12%가 82.3%가 됐습니다"'),
        visual: z.enum(['beforeAfter', 'steps', 'numbers']).describe('beforeAfter: 바뀌기 전과 뒤, steps: 3~4단계 흐름, numbers: 숫자 카드'),
        before: z.object({ value: z.string(), label: z.string() }).describe('beforeAfter일 때 전 숫자와 그때 방식 짧게. 아니면 둘 다 빈 문자열'),
        after: z.object({ value: z.string(), label: z.string() }).describe('beforeAfter일 때 뒤 숫자와 바꾼 방식 짧게. 아니면 둘 다 빈 문자열'),
        steps: z.array(z.string()).describe('steps일 때 단계마다 12자 안팎 명사형 3~4개. 아니면 빈 배열'),
        numbers: z.array(z.object({ value: z.string(), label: z.string() })).describe('numbers일 때 숫자 2~3개. 아니면 빈 배열'),
        note: z.string().describe('보충 한 줄: 기간, 건수, 쓴 방법을 " | "로 나눠 짧게'),
        atCompany: z.string().describe('"[회사]에서" 다음에 올 한 문장, 습니다체. 이 경험을 입사 뒤 어떻게 쓸지'),
      }),
    )
    .describe('사례 3~7개. 공고의 주요 업무 순서로'),
  plan: z
    .array(
      z.object({
        when: z.enum(['3개월', '6개월', '12개월']),
        text: z.string().describe('그때까지 할 일 한 문장, 습니다체. 공고에 적힌 일로'),
      }),
    )
    .describe('입사 후 1년, 3개월, 6개월, 12개월 하나씩'),
  design: z
    .object({
      brand: z.string().describe('이 회사의 대표 브랜드 색 #rrggbb. 로고와 홈페이지에서 찾은 색이 있으면 그 색을 먼저 보고, 회사의 실제 브랜드 색으로 고르세요. 모르면 빈 문자열'),
      accent: z.string().describe('회사 디자인에 함께 쓰이는 둘째 색 #rrggbb (예: 로고의 다른 색). 없으면 빈 문자열'),
    })
    .describe('포트폴리오를 칠할 회사 색. 흰색, 검정, 회색은 넣지 마세요'),
});
export type PortfolioDraft = z.infer<typeof PortfolioDraft>;

/** 마스터 포트폴리오 (공고 없이 경험 전부). 맞춤본과 같은 사례 모양에서 공고에 딸린 칸(지원동기, 하는 일, 대응표, 계획, 회사 색)을 뺀다 */
export const MasterPortfolioDraft = z.object({
  claim: z.string().describe('표지 한 줄. 내가 해 온 일을 습니다체 한 문장, 30자 안팎. 지원 회사 이야기는 넣지 않는다'),
  keyNumbers: PortfolioDraft.shape.keyNumbers,
  cases: z
    .array(PortfolioDraft.shape.cases.element.omit({ atCompany: true }))
    .describe('경험 목록의 경험마다 사례 하나(따로 보여 줄 일이 둘이면 둘). 경험 목록 순서 그대로'),
});
export type MasterPortfolioDraft = z.infer<typeof MasterPortfolioDraft>;
export type PortfolioCase = PortfolioDraft['cases'][number];
