import { z } from 'zod';

/**
 * 공고 맞춤 포트폴리오 (AI가 내는 값). 사용자의 최신 손 포트폴리오(모두투어 채널, 제휴영업 슬라이드) 모양을 따른다.
 * 표지(주장, 숫자 3개), 지원동기, 직무 이해(업무 3개), 프로필, 사례 한 장씩, 입사 후 1년, 마무리.
 * 장마다 짧은 이름(화면이 붙임) 아래 그 장을 한 문장으로 말하는 제목이 있다.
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
  headlines: z
    .object({
      motive: z.string().describe('지원동기 장 제목. 회사 숫자나 소식에서 본 회사의 지금을 한 문장으로, 25자 안팎. 예 모양: "혜택 하나로 예약이 두 배가 되는 회사"'),
      tasks: z.string().describe('직무 이해 장 제목. 이 직무의 일을 내가 해 봤다는 한 문장, 25자 안팎. 개수로 소개하지 않는다. 예 모양: "제휴영업이 하는 일, 이미 해 봤습니다"'),
      plan: z.string().describe('입사 후 계획 장 제목, 20자 안팎. 예 모양: "입사 후 1년, 이렇게 일하겠습니다"'),
    })
    .describe('장마다 붙는 제목 문장. 습니다체나 명사형'),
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
    text: z.string().describe('지원동기 3~4문장, 습니다체. 앞 두 문장은 회사 숫자나 소식에서 본 회사의 지금, 뒤 문장은 그래서 필요한 일과 그 일이 내가 해 온 일이라는 것'),
  }),
  tasks: z
    .array(
      z.object({
        task: z.string().describe('공고에 적힌 이 직무의 주요 업무, 15자 안팎 명사형 (예: "공동 마케팅과 프로모션 기획")'),
        mine: z.string().describe('그 업무와 이어지는 내 경험 한 줄, 15자 안팎 명사형 (예: "가맹점 상황별 맞춤 제안 설계"). 경험 자료에 있는 일만'),
        number: z.string().describe('그 경험을 크게 보여 줄 값 하나. 자료의 숫자 그대로(예: "82.3%"), 숫자가 없으면 짧은 말(예: "리드 → 입점", "기준 2개")'),
      }),
    )
    .describe('공고의 주요 업무 3개와 내 경험'),
  profile: z
    .array(
      z.object({
        org: z.string().describe('경험 목록에 적힌 회사나 단체 이름 그대로'),
        duties: z.array(z.string()).describe('그곳에서 한 일 2~3개, 각 12자 안팎 명사형 (예: "대형 가맹점 100곳 전담"). 경험 목록에 있는 일만'),
      }),
    )
    .describe('프로필 장의 경력 줄. 경험 목록의 회사나 단체마다 하나, 경험 목록 순서대로'),
  cases: z
    .array(
      z.object({
        cardId: z.string().describe('[경험 목록]의 id 그대로'),
        title: z.string().describe('결과를 말하는 습니다체 한 문장, 25자 안팎. 한 일과 결과를 쉼표 하나로 나눠도 된다. 예 모양: "제안 방식을 바꾸자, 12%가 82.3%가 됐습니다", "멈춘 영업건은 입점까지 따라갑니다"'),
        visual: z
          .enum(['beforeAfter', 'steps', 'numbers', 'items'])
          .describe('beforeAfter: 바뀌기 전과 뒤(또는 내가 한 일과 팀에 생긴 변화), steps: 일한 순서 3~5단계, numbers: 숫자 2~3개, items: 만든 것이나 맡은 일 3~5개'),
        before: z
          .object({ kicker: z.string().describe('왼쪽 칸 이름. 보통 "이전", 내가 한 일과 그 효과면 "제가 한 일"'), value: z.string(), label: z.string().describe('그때 방식이나 한 일, 20자 안팎 명사형 (예: "모든 가맹점에 같은 기능 설명"). 문장으로 쓰지 않는다') })
          .describe('beforeAfter일 때만. 아니면 세 칸 모두 빈 문자열'),
        after: z
          .object({ kicker: z.string().describe('오른쪽 칸 이름. 보통 "이후", 아니면 "팀에 생긴 변화"'), value: z.string(), label: z.string().describe('바꾼 방식이나 생긴 변화, 20자 안팎 명사형 (예: "업종별 패키지 제안"). 문장으로 쓰지 않는다') })
          .describe('beforeAfter일 때만. 아니면 세 칸 모두 빈 문자열'),
        steps: z.array(z.string()).describe('steps나 items일 때 칸마다 10자 안팎 명사형. 아니면 빈 배열'),
        numbers: z
          .array(z.object({ value: z.string(), label: z.string().describe('그 숫자가 무엇인지 15자 안팎') }))
          .describe('그림 아래 숫자 줄 2~3개. steps나 items와 함께 써도 된다. 자료에 숫자가 셋 이상이면 꼭 채우기. 없으면 빈 배열'),
        context: z.string().describe('그때 상황이나 한 일을 1~2문장, 습니다체, 60자 안팎. 그림과 제목에 없는 내용으로. 쓸 것이 없으면 빈 문자열'),
        note: z.string().describe('쓰지 않는 칸. 빈 문자열'),
        tools: z.string().describe('쓰지 않는 칸. 빈 문자열'),
        atCompany: z.string().describe('"[회사]에서" 다음에 올 한 문장, 습니다체. 이 경험을 입사 뒤 어떻게 쓸지'),
      }),
    )
    .describe('사례 3~7개. 공고의 주요 업무 순서로'),
  plan: z
    .array(
      z.object({
        when: z.enum(['3개월', '6개월', '12개월']),
        title: z.string().describe('그때 할 일 이름, 10자 안팎 명사형 (예: "채널 구조 익히기")'),
        text: z.string().describe('그때까지 할 일 한 문장, 30자 안팎. 공고에 적힌 일로'),
      }),
    )
    .describe('입사 후 1년, 3개월, 6개월, 12개월 하나씩'),
  closing: z.string().describe('마지막 장 한 줄. 표지 주장을 다른 말로 다시, 20자 안팎 (예: "다음 프로모션의 답, 숫자에서 찾겠습니다")'),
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
  profile: PortfolioDraft.shape.profile,
  cases: z
    .array(PortfolioDraft.shape.cases.element.omit({ atCompany: true }))
    .describe('경험 목록의 경험마다 사례 하나(따로 보여 줄 일이 둘이면 둘). 경험 목록 순서 그대로'),
});
export type MasterPortfolioDraft = z.infer<typeof MasterPortfolioDraft>;
export type PortfolioCase = PortfolioDraft['cases'][number];
