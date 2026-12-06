import { z } from 'zod';

/**
 * 공고 맞춤 포트폴리오 (AI가 내는 값). 사용자의 최신 손 포트폴리오(신성통상 영업관리, 2026-12-03) 모양을 따른다.
 * 표지("~을 맡아 본 영업관리 지원자, 이름입니다"), 목차, 자기소개, 지원동기(회사 숫자와 왜 회사, 왜 직무, 왜 나),
 * 경력마다 한 장(사례 칸 2~3개, 칸마다 그림과 자료 모양대로의 줄), 감사합니다.
 * 예전 모양(직무 이해, 입사 후 1년, 회사에서 한 줄)의 칸은 남은 초안을 읽으려고 두고 새로 채우지 않는다.
 */
export const PortfolioDraft = z.object({
  claim: z.string().describe('표지에서 "[직무] 지원자, [이름]입니다" 앞에 붙는 꾸밈말. 맡아 본 범위를 숫자로, 25자 안팎, "~본"이나 "~한"으로 끝낸다. 예 모양: "가맹점 100곳과 에이전시 15곳을 맡아 본"'),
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
      motive: z.string().describe('지원동기 장 맨 위 한 문장. 회사의 지금과 지원 직무를 잇는 습니다체, 45자 안팎. 예 모양: "매장별 매출과 재고를 챙기는 일이 중요해진 지금, 올젠 영업관리에 지원합니다"'),
      tasks: z.string().describe('쓰지 않는 칸. 빈 문자열'),
      plan: z.string().describe('쓰지 않는 칸. 빈 문자열'),
    })
    .describe('장 제목'),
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
    text: z.string().describe('쓰지 않는 칸. 빈 문자열'),
    why: z
      .object({
        company: z.string().describe('왜 이 회사인가. 2~3문장 습니다체. 회사 자료의 숫자나 소식으로 회사의 지금을 말하고, 그래서 커진 일과 그 일에 쓰고 싶은 내 경험 하나'),
        role: z.string().describe('왜 이 직무인가. 2~3문장 습니다체. 내가 맡아 본 범위와 한 일이 이 직무의 일과 가장 가깝다는 것을 경험 자료의 사실로'),
        me: z.string().describe('왜 나인가. 2~3문장 습니다체. 일하는 방식이 드러나는 경험 하나를 구체적으로 (예: 매주 바뀌는 기준을 엑셀 파일 하나에 탭 5개로 정리)'),
      })
      .describe('지원동기 장의 세 칸'),
  }),
  tasks: z
    .array(
      z.object({
        task: z.string(),
        mine: z.string(),
        number: z.string(),
      }),
    )
    .describe('쓰지 않는 칸. 빈 배열'),
  profile: z
    .array(
      z.object({
        org: z.string().describe('경험 목록에 적힌 회사나 단체 이름 그대로'),
        intro: z.string().describe('회사 장 맨 위 한 문장. 그곳이 어떤 곳이고 내가 무슨 일을 하는지 습니다체 40~70자 (예: "쿠팡이츠 상점 영업 채널인 영업대행사가 가져온 영업건을 검수해 등록하고, 입점 이후 이슈까지 챙기는 일을 하고 있습니다."). 자료에 있는 일만, 없으면 빈 문자열'),
        duties: z.array(z.string()).describe('그곳에서 한 일 2~3개, 각 12자 안팎 명사형 (예: "대형 가맹점 100곳 전담"). 경험 목록에 있는 일만'),
        work: z
          .array(z.object({ name: z.string().describe('업무 이름 8자 안팎 (예: "리드 검수")'), text: z.string().describe('그 업무가 무엇인지 20자 안팎 명사형 (예: "입점 적합 기준 평가")') }))
          .describe('회사 장 맨 위 업무 띠. 자료에 그곳의 업무 흐름이나 맡은 업무가 3개 이상 적혀 있을 때만 3~6개, 아니면 빈 배열'),
      }),
    )
    .describe('프로필 장의 경력 줄. 경험 목록의 회사나 단체마다 하나, 경험 목록 순서대로'),
  cases: z
    .array(
      z.object({
        cardId: z.string().describe('[경험 목록]의 id 그대로'),
        title: z.string().describe('사례 칸 맨 위 이름, 12자 안팎 명사형. 예 모양: "가맹점 이탈 방지", "업셀링", "업무 기준 정리", "VBA 자동화", "처리량"'),
        visual: z
          .enum(['beforeAfter', 'steps', 'numbers', 'items'])
          .describe('칸 위에 둘 그림 하나. beforeAfter: 숫자가 바뀐 일(약 12% → 82.3%), steps: 일한 순서 3~5단계, numbers: 크게 보여 줄 숫자 1~2개, items: 만든 자료나 맡은 일 3~5개'),
        before: z
          .object({ kicker: z.string().describe('왼쪽 칸 이름. 보통 "이전", 내가 한 일과 그 효과면 "제가 한 일"'), value: z.string(), label: z.string().describe('그때 방식이나 한 일, 20자 안팎 명사형 (예: "모든 가맹점에 같은 기능 설명"). 문장으로 쓰지 않는다') })
          .describe('beforeAfter일 때만. 아니면 세 칸 모두 빈 문자열'),
        after: z
          .object({ kicker: z.string().describe('오른쪽 칸 이름. 보통 "이후", 아니면 "팀에 생긴 변화"'), value: z.string(), label: z.string().describe('바꾼 방식이나 생긴 변화, 20자 안팎 명사형 (예: "업종별 패키지 제안"). 문장으로 쓰지 않는다') })
          .describe('beforeAfter일 때만. 아니면 세 칸 모두 빈 문자열'),
        steps: z
          .array(z.string())
          .describe('steps나 items일 때 칸마다 10자 안팎 명사형. items는 "이름: 짧은 설명"(예: "상담 흐름: 단계별 안내 순서")이나 바꾼 예 "전 → 후"(예: "창신1동 → 창신동")로 써도 된다. 아니면 빈 배열'),
        numbers: z
          .array(z.object({ value: z.string(), label: z.string().describe('그 숫자가 무엇인지 15자 안팎 (예: "신규 원장 입문교육 소요시간")') }))
          .describe('numbers 그림일 때 숫자 1~2개. 아니면 빈 배열'),
        rows: z
          .array(
            z.object({
              label: z.string().describe('줄 앞 꼬리표 2~4자. 자료가 문제, 기준, 행동, 협업, 결과로 나뉘어 있으면 그 말, 그 일에 맞는 이름(캠프, 기획, 홍보)도 된다. 숫자나 사실을 나열하는 줄은 빈 문자열'),
              text: z.string().describe('1~2문장 습니다체. 경험 자료의 문장을 거의 그대로 두고 다듬기만'),
            }),
          )
          .describe('그림 아래 줄 1~5개. 자료 모양을 따른다. 모든 사례를 문제, 행동, 결과 세 줄로 맞추지 않는다. 같은 말을 두 줄에 쓰지 않는다'),
        table: z
          .object({ head: z.array(z.string()), rows: z.array(z.array(z.string())) })
          .describe('자료에 종류별로 나눈 내용(예: 업종별 하드웨어, 소프트웨어, 부자재)이 있을 때만 표. head는 칸 이름 2~4개, rows는 줄마다 head와 같은 수의 칸. 없으면 head와 rows 모두 빈 배열'),
        examples: z.array(z.string()).describe('자료에 실제 사례(가게, 고객, 상황)가 적혀 있을 때만 1~2개, 각 "누가: 무슨 일" 한 문장 습니다체 (예: "이탈했던 족발집: 매장 방문 때 이탈을 알고 계속 연락해 재계약을 이끌었습니다."). 없으면 빈 배열'),
        context: z.string().describe('쓰지 않는 칸. 빈 문자열'),
        note: z.string().describe('쓰지 않는 칸. 빈 문자열'),
        tools: z.string().describe('쓰지 않는 칸. 빈 문자열'),
        atCompany: z.string().describe('쓰지 않는 칸. 빈 문자열'),
      }),
    )
    .describe('사례 4~12개. 공고와 가까운 회사부터, 같은 회사 사례는 붙여서. 장 수가 많아져도 된다'),
  plan: z
    .array(
      z.object({
        when: z.enum(['3개월', '6개월', '12개월']),
        title: z.string(),
        text: z.string(),
      }),
    )
    .describe('쓰지 않는 칸. 빈 배열'),
  closing: z.string().describe('쓰지 않는 칸. 빈 문자열'),
  design: z
    .object({
      brand: z.string().describe('이 회사의 대표 브랜드 색 #rrggbb. 로고와 홈페이지에서 찾은 색이 있으면 그 색을 먼저 보고, 회사의 실제 브랜드 색으로 고르세요. 모르면 빈 문자열'),
      accent: z.string().describe('회사 디자인에 함께 쓰이는 둘째 색 #rrggbb (예: 로고의 다른 색). 없으면 빈 문자열'),
      style: z
        .enum(['paper', 'solid', 'clean'])
        .describe('장 모양. paper: 크림 바탕에 흰 카드와 회사 색 띠(기본), solid: 장 머리와 표지를 회사 색으로 넓게 칠한 굵은 모양, clean: 흰 바탕에 선만 쓴 담백한 모양. 회사 홈페이지와 브랜드 느낌에 가까운 것으로'),
    })
    .describe('포트폴리오를 칠할 회사 색. 흰색, 검정, 회색은 넣지 마세요'),
});
/**
 * 맞춤본의 회사 컨셉 덱. 마스터를 바탕으로 다시 짠 내용을 회사 컨셉에 맞춰 장 구성, 배치, 디자인까지 AI가 새로 그린 것.
 * 서버가 거른 HTML과 CSS만 남고, 앱은 스크립트가 돌지 않는 iframe에 띄운다 (apps/server/src/portfolioDeck.ts)
 */
export interface PortfolioDeck {
  motif: string;
  css: string;
  pages: string[];
}

/** 맞춤본을 만들기 전에 AI가 웹에서 찾아 정리한 회사, 주력 상품, 산업 분석. 내용과 덱이 함께 본다 */
export interface PortfolioConcept {
  industry: string;
  trend: string;
  products: { name: string; what: string; looks: string; site?: string; app?: string }[];
  customers: string;
  brandLook: string;
  roleFocus: string;
  contentAngle: string[];
  motif: string;
  motifPlan: string;
  /** 장에 크게 그릴 컨셉 물건과 생김새 */
  objects: { name: string; parts: string }[];
  /** 회사 디자인 코드에서 고른 색 (#rrggbb) */
  colors: string[];
  /** 상품 사이트와 앱 화면을 직접 보고 뽑은 디자인 코드 (productLook.ts) */
  look?: { shapes: string; screen: string; type: string; signature: string[]; from: string[] };
  sources: string[];
}

export type PortfolioDraft = z.infer<typeof PortfolioDraft> & { deck?: PortfolioDeck; concept?: PortfolioConcept };

/** 마스터 포트폴리오 (공고 없이 경험 전부). 맞춤본과 같은 사례 모양에서 공고에 딸린 칸(지원동기, 하는 일, 대응표, 계획, 회사 색)을 뺀다 */
export const MasterPortfolioDraft = z.object({
  claim: z.string().describe('표지에서 "[직무] 지원자, [이름]입니다" 앞에 붙는 꾸밈말. 맡아 본 범위를 숫자로, 25자 안팎, "~본"이나 "~한"으로 끝낸다. 예 모양: "가맹점 100곳과 에이전시 15곳을 맡아 본"'),
  keyNumbers: PortfolioDraft.shape.keyNumbers,
  profile: PortfolioDraft.shape.profile,
  why: z
    .object({
      role: z.string().describe('지원동기 장의 "왜 이 직무인가". 회사 이름 없이 2~3문장 습니다체. 내가 맡아 본 범위와 한 일이 원하는 직무의 일과 가장 가깝다는 것을 경험 자료의 사실로'),
      me: z.string().describe('지원동기 장의 "왜 나인가". 회사 이름 없이 2~3문장 습니다체. 일하는 방식이 드러나는 경험 하나를 구체적으로'),
    })
    .describe('어느 회사에 내도 같은 지원동기 두 칸. 맞춤 포트폴리오가 그대로 옮겨 쓴다'),
  cases: z
    .array(PortfolioDraft.shape.cases.element.omit({ atCompany: true }))
    .describe('경험 목록의 경험마다 사례 하나(따로 보여 줄 일이 둘이면 둘). 경험 목록 순서 그대로, 같은 회사 사례는 붙여서'),
});
export type MasterPortfolioDraft = z.infer<typeof MasterPortfolioDraft>;
export type PortfolioCase = PortfolioDraft['cases'][number];
