import { z } from 'zod';

/**
 * AI 응답 스키마. 서버의 모든 제공자(Claude API / Claude 구독 CLI / ChatGPT 구독 CLI)가
 * 같은 JSON Schema로 구조화 출력을 받도록 여기 한 곳에서 정의한다.
 * 구조화 출력 제약상 optional 대신 nullable + required 로 둔다.
 */

export const SourceRef = z.object({
  title: z.string(),
  url: z.string().nullable(),
});
export type SourceRef = z.infer<typeof SourceRef>;

export const CompanyInsight = z.object({
  companySummary: z.string().describe('회사가 실제로 하는 일 한두 문장: 주요 브랜드나 제품, 서비스 이름과 사업 규모. 채용 이야기는 쓰지 않음'),
  // 예전에 저장한 조사 결과에는 없으니 optional
  recentNews: z
    .array(
      z.object({
        title: z.string().describe('지원 동기에 꺼낼 수 있는 최근 소식 한 줄 (해요체, 30자 안팎)'),
        when: z.string().nullable().describe('소식이 나온 때 "2026-09" 형식. 모르면 null'),
        url: z.string().nullable().describe('소식을 확인한 페이지 주소'),
      }),
    )
    .optional()
    .describe('웹 검색으로 확인한 최근 1년 안의 회사 소식(신제품, 캠페인, 사업 확장) 0~2개. 검색하지 못했으면 빈 배열'),
  talentTraits: z
    .array(
      z.object({
        trait: z.string().describe('인재상 키워드 (예: 주도성)'),
        description: z.string(),
        evidence: z.string().describe('공고나 회사 자료에서 옮긴 문장 또는 요약. 출처가 없으면 빈 문자열'),
        verified: z.boolean().describe('회사/공고 공식 자료로 확인된 경우 true'),
      }),
    )
    .describe('3~6개'),
  roleExpectations: z.array(z.string()).describe('해당 직무에서 기대하는 역량 3~6개'),
  pastQuestions: z
    .array(
      z.object({
        question: z.string(),
        source: z.string().describe('질문이 실린 곳의 이름 (예: "잡플래닛 면접 후기"). 사용자 메모에서 왔으면 "사용자 입력"'),
        // 예전에 저장한 조사 결과에는 없으니 optional도 함께 둔다
        year: z.number().nullable().optional().describe('후기를 쓴 해(예: 2025). 후기에 적혀 있지 않으면 null'),
      }),
    )
    .describe('확인된 기출/후기 질문. 없으면 빈 배열. 만들어내지 말 것'),
  // 예전에 저장한 조사 결과에는 없으니 optional
  resultTiming: z
    .object({
      text: z.string().describe('지난 서류 발표 시기와 방법 한 문장, 해요체로 전해 듣는 말투 (예: "마감 2주쯤 뒤 문자로 발표했대요"). 연도 말은 빼고'),
      source: z.string().describe('그 이야기가 실린 곳의 이름 (예: "잡플래닛 후기")'),
      year: z.number().nullable().describe('후기를 쓴 해. 적혀 있지 않으면 null'),
    })
    .nullable()
    .optional()
    .describe('웹 검색으로 찾은 이 회사의 지난 서류 발표 시기 후기. 출처를 댈 수 없으면 null'),
  // 임원면접 질문에 쓰는 사업 이야기. 예전에 저장한 조사 결과에는 없으니 optional
  businessFacts: z
    .array(
      z.object({
        kind: z.enum(['model', 'revenue', 'performance', 'issue', 'competitor']).describe('model: 돈을 버는 구조, revenue: 주요 수익원, performance: 최근 실적 흐름, issue: 최근 사업 이슈, competitor: 경쟁사와 견주는 자리'),
        text: z.string().describe('해요체 한 문장, 50자 안팎. 숫자는 자료에 적힌 그대로'),
        when: z.string().nullable().describe('그 사실이 나온 때 "2026-09" 형식. 모르면 null'),
        source: z.string().describe('확인한 곳 이름 (예: "금융감독원 전자공시", "OO 공식 블로그", "OO 기사")'),
        url: z.string().nullable().describe('확인한 페이지 주소'),
      }),
    )
    .optional()
    .describe('확인한 사업 사실 4~10개. 출처를 댈 수 없는 것은 넣지 않음'),
  // 회사 알아보기에 보여 줄 제품 목록. 예전에 저장한 조사 결과에는 없으니 optional
  products: z
    .array(
      z.object({
        name: z.string().describe('제품, 브랜드, 서비스 이름 그대로'),
        isNew: z.boolean().describe('최근 1년 안에 나온 신제품이면 true'),
        note: z.string().nullable().describe('무엇인지 20자 안팎 (예: "편의점용 단백질 바")'),
        when: z.string().nullable().describe('신제품이면 나온 때 "2026-09" 형식. 모르면 null'),
        source: z.string().describe('확인한 곳 이름'),
        url: z.string().nullable().describe('확인한 페이지 주소'),
      }),
    )
    .optional()
    .describe('대표 제품군 3~6개와 최근 신제품 0~3개. 확인한 것만'),
  sources: z.array(SourceRef),
  caveats: z.string().describe('정보의 한계, 출처 없이 짐작한 부분'),
});
export type CompanyInsight = z.infer<typeof CompanyInsight>;

export const QuestionCategory = z.enum(['intro', 'motivation', 'experience', 'technical', 'culture', 'situation', 'past']);
export type QuestionCategory = z.infer<typeof QuestionCategory>;

export const InterviewQuestion = z.object({
  id: z.string(),
  text: z.string().describe('면접관이 소리 내어 묻는 말 그대로. 한두 문장, 40~60자 안팎, 하나만 묻는 구어 존댓말'),
  category: QuestionCategory,
  intent: z.string().describe('면접관이 이 질문으로 확인하려는 것'),
  traitsProbed: z.array(z.string()).describe('확인하려는 인재상/역량 키워드'),
  timeLimitSec: z.number().describe('권장 답변 시간(초). 자기소개 60~90, 일반 60~120'),
  fromPastQuestion: z.boolean().describe('기출/후기 질문을 바탕으로 했으면 true'),
  basis: z
    .string()
    .nullable()
    .describe('출처가 확실할 때만 "이 질문은 OO 인재상에서 나왔어요" 같은 한 문장. 출처가 약하면 null'),
  askedBy: z.string().nullable().describe('다대일 면접이면 묻는 면접관 (예: "실무 팀장", "인사 담당"). 아니면 null'),
  // 내부 표시: 이 질문이 짚은 지원자 서류 문장. 서버가 다시 재서 단다. 화면에는 보여 주지 않는다
  docQuote: z.string().nullable().optional().describe('지원자 서류(자기소개서, 이력서, 경험)의 문장을 짚은 질문이면 그 구절을 서류에 적힌 그대로. 아니면 null'),
  // AI 면접의 가치관 고르기: 둘 중 하나를 고르는 두 선택지. 화면에 카드로 보여 준다
  choices: z.array(z.string()).nullable().optional().describe('AI 면접에서 둘 중 하나를 고르는 질문이면 두 선택지(각 20자 안쪽). 아니면 null'),
});
export type InterviewQuestion = z.infer<typeof InterviewQuestion>;

export const QuestionSet = z.object({
  questions: z.array(InterviewQuestion),
});
export type QuestionSet = z.infer<typeof QuestionSet>;

/** 내용 채점표: 항목마다 0(없음), 1(약함), 2(있지만 흐림), 3(분명함). 서버가 이 합으로 내용 점수를 다시 매겨 같은 답의 점수 흔들림을 줄인다 */
const RubricLevel = z.number().describe('0 없음, 1 약함, 2 있지만 흐림, 3 분명함');
export const ContentRubric = z.object({
  answered: RubricLevel.describe('질문이 물은 것에 바로 답했는지. 0~3'),
  myPart: RubricLevel.describe('내가 직접 한 일이 분명한지. 0~3'),
  result: RubricLevel.describe('결과와 무엇이 달라졌는지(숫자나 장면)가 있는지. 0~3'),
  reasoning: RubricLevel.describe('무엇을 보고 왜 그렇게 판단했는지가 있는지. 0~3'),
  order: RubricLevel.describe('결론이 앞에 오고 흐름이 따라가기 쉬운지. 0~3'),
});
export type ContentRubric = z.infer<typeof ContentRubric>;

/**
 * 내용 채점표 종류. 서버가 질문 종류로 골라 평가 응답에 rubricKind로 함께 준다 (apps/server/src/postprocess.ts RUBRIC).
 * star 경험 질문, situation 상황 판단 질문(임원면접 사업 질문, PT 주제), intro 자기소개, motivation 지원 동기, closing 마지막 한마디, culture 인성, technical 직무 지식
 */
export const RUBRIC_KINDS = ['star', 'situation', 'intro', 'motivation', 'closing', 'culture', 'technical'] as const;
export type RubricKind = (typeof RUBRIC_KINDS)[number];
export const isRubricKind = (v: unknown): v is RubricKind => typeof v === 'string' && (RUBRIC_KINDS as readonly string[]).includes(v);

export const AnswerFeedback = z.object({
  contentScore: z.number().describe('내용 점수 0~100'),
  contentRubric: ContentRubric.optional().catch(undefined).describe('내용 채점표. 항목마다 0~3'),
  deliveryScore: z.number().describe('전달력 점수 0~100 (발화 지표 반영)'),
  fitScore: z.number().describe('인재상/직무 적합도 0~100'),
  summary: z.string().describe('한두 문장 총평'),
  structure: z.object({
    hasSituation: z.boolean(),
    hasAction: z.boolean(),
    hasResult: z.boolean(),
    comment: z.string(),
  }),
  traitFit: z.array(
    z.object({
      trait: z.string(),
      level: z.enum(['strong', 'partial', 'missing', 'conflict']),
      comment: z.string(),
    }),
  ),
  awkwardExpressions: z.array(
    z.object({
      original: z.string().describe('답변에서 그대로 인용'),
      suggestion: z.string(),
      reason: z.string(),
    }),
  ),
  consistencyIssues: z
    .array(
      z.object({
        answerSays: z.string().describe('답변에서 말한 내용'),
        documentSays: z.string().describe('이력서/자소서/포트폴리오에 적힌 내용'),
        risk: z.string().describe('면접관이 의심할 수 있는 이유와 정리 방법'),
      }),
    )
    .describe('제출 서류와 답변이 어긋나는 지점. 서류가 없거나 어긋남이 없으면 빈 배열'),
  spokenStyle: z.object({
    soundsMemorized: z.boolean().describe('문어체나 외운 글을 읽는 듯한 답변이면 true'),
    comment: z.string(),
  }),
  strengths: z.array(z.string()),
  improvements: z
    .array(z.string())
    .describe('우선순위 순 보강점. 항목마다 답변에서 실제로 한 말을 따옴표로 짧게 짚고, 무엇을 어떻게 바꿀지 한 줄로. "자신감 있게", "구체적으로", "명확하게" 같은 막연한 말만으로 쓰지 말 것'),
  improvedAnswer: z
    .string()
    .describe('지원자가 실제로 쓴 단어와 말투(어미, 자주 쓰는 표현)를 최대한 살리고 순서와 구조만 다듬은 답변. 사용자가 말한 사실만 쓰고, 문어체로 바꾸지 말 것'),
  interviewerNote: z.object({
    impression: z.string().describe('면접관이 이 답변을 듣고 평가표에 적을 한 줄 인상'),
    liked: z.string().describe('면접관이 좋게 본 점 한 가지'),
    concern: z.string().describe('면접관이 걱정하거나 더 확인하고 싶은 점 한 가지. 없으면 빈 문자열'),
  }),
  followUpQuestion: z.string().nullable().describe('실제 면접관이 이어서 물을 꼬리질문. 필요 없으면 null'),
  cut: z
    .array(
      z.object({
        quote: z.string().describe('답에서 없어도 되는 부분을 글자 그대로 (15~80자)'),
        why: z.string().describe('왜 빼도 되는지 한 줄'),
      }),
    )
    .optional()
    .catch(undefined)
    .describe('권장 시간보다 길게 말한 답에서 잘라도 되는 곳 1~3개. 길지 않았으면 빈 배열'),
});
export type AnswerFeedback = z.infer<typeof AnswerFeedback>;

/**
 * 꼬리질문이 묻는 종류: 실제로 했는지, 내가 맡은 몫, 결과, 다시 한다면, 예를 들어 구체 끌어내기, 배운 것.
 * 기술 질문(category=technical)은 따로: why 왜 그 방법, alternative 다른 선택지와 비교, principle 원리, scale 규모가 커지면, failure 장애가 나면,
 * basic 답이 무너졌을 때(모름, 틀림) 한 단계 쉬운 확인 질문
 */
export const FollowUpProbe = z.enum(['didIt', 'myPart', 'result', 'redo', 'example', 'learned', 'why', 'alternative', 'principle', 'scale', 'failure', 'basic']);
export type FollowUpProbe = z.infer<typeof FollowUpProbe>;

/** 답변 직후 바로 묻는 꼬리질문 (평가 전체를 기다리지 않게 따로, 빠르게) */
export const FollowUp = z.object({
  followUpQuestion: z.string().nullable().describe('실제 면접관이 이어서 물을 꼬리질문 하나. 필요 없으면 null'),
  quote: z
    .string()
    .nullable()
    .default(null)
    .describe('꼬리질문이 집은 답변 구절. 답변에 있는 말을 글자 그대로 20자 안팎으로. 집을 말이 없으면 null'),
  // 내부 표시: "자소서엔 ~라고 쓰셨는데"처럼 서류 문장을 짚었으면 그 구절. 화면에는 보여 주지 않는다
  docQuote: z.string().nullable().optional().describe('답에 없는 숫자나 일을 서류에서 짚었으면 그 서류 구절을 글자 그대로. 아니면 null'),
  probe: FollowUpProbe.nullable()
    .default(null)
    .describe('무엇을 묻는지: didIt 실제로 했는지, myPart 내가 맡은 몫, result 결과, redo 다시 한다면, example 예를 들어 구체를 끌어내기, learned 그 일에서 배운 것(영어 면접). 기술 질문은 why 왜 그 방법, alternative 다른 선택지와 비교, principle 원리, scale 규모가 커지면, failure 장애가 나면, basic 답이 무너졌을 때 쉬운 확인'),
  // 이 꼬리질문 뒤로 더 내려갈지. 답이 탄탄하면 true(한 단계 더 깊이), 이미 충분히 확인했거나 더 파도 얻을 게 없으면 false
  continue: z.boolean().nullable().optional().describe('이 꼬리질문을 할 만큼 방금 답이 더 파고들 가치가 있으면 true, 이미 충분히 확인했으면 false'),
  continueReason: z.string().nullable().optional().describe('continue를 그렇게 정한 이유 한 줄'),
});
export type FollowUp = z.infer<typeof FollowUp>;

export const SessionSummary = z.object({
  overallScore: z.number().describe('0~100'),
  headline: z.string().describe('한 줄 총평'),
  topFix: z
    .object({
      answerNumber: z.number().describe('고칠 점이 나온 답변 번호 (문항별 결과의 n)'),
      quote: z.string().describe('그 답변에서 지원자가 실제로 한 말을 글자 그대로 짧게 (40자 안쪽). 고칠 말이 딱 집히지 않으면 빈 문자열'),
      problem: z.string().describe('그 말에서 무엇이 빠졌거나 넘쳤는지 한 문장. "자신감", "구체적으로", "명확하게" 같은 막연한 말 금지'),
      rewrite: z.string().describe('그 말을 이렇게 바꾸면 된다는 문장 예시 한두 문장. 지원자가 말한 사실 안에서만'),
      repeats: z
        .array(z.object({ answerNumber: z.number(), quote: z.string() }))
        .catch([])
        .default([])
        .describe('같은 약점이 되풀이된 다른 답변의 번호와 그 답변 속 말 그대로 (40자 안쪽). 없으면 빈 배열'),
      why: z.string().catch('').default('').describe('면접관이 이 약점을 듣고 지원자를 어떻게 읽는지 한 문장'),
    })
    .describe('이번 면접에서 가장 먼저 고칠 점 딱 하나. 한 답변의 실수보다 여러 답에 되풀이되는 약점'),
  topPriorities: z.array(z.string()).describe('다음 연습까지 고칠 3가지. 각각 실제로 한 말을 짚고 바꿀 행동으로'),
  nextOne: z.string().describe('다음 연습에서 할 행동 딱 하나. 40자 안팎의 한 문장 (예: "첫 문장에 결론부터 말하기")'),
  traitCoverage: z.array(
    z.object({
      trait: z.string(),
      level: z.enum(['strong', 'partial', 'missing', 'conflict']),
      comment: z.string(),
    }),
  ),
  deliveryComment: z.string().describe('말버릇, 속도, 시간 관리 종합'),
  nextPracticePlan: z.array(z.string()),
  verdict: z
    .object({
      level: z.enum(['pass', 'borderline', 'notYet']).describe('이 회사 면접관이 이 답변들만 듣고 내릴 판정. pass=다음 전형에 올릴 만함, borderline=다른 지원자에 따라 갈림, notYet=이대로면 떨어질 가능성이 큼'),
      reasons: z.array(z.string()).describe('판정 이유 2~3개. 몇 번 답변의 어떤 점 때문인지 구체적으로'),
      levelUp: z.string().describe('한 단계 올라가려면 고칠 것 하나. pass면 확실히 붙으려면 다듬을 것'),
    })
    .describe('면접관 판정. 확률이나 퍼센트로 말하지 말 것'),
});
export type SessionSummary = z.infer<typeof SessionSummary>;

export const DocumentDraft = z.object({
  title: z.string(),
  sections: z.array(z.object({ heading: z.string(), body: z.string() })),
  missingFacts: z.array(z.string()).describe('작성에 필요하지만 사용자가 제공하지 않은 정보'),
});
export type DocumentDraft = z.infer<typeof DocumentDraft>;

export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>;
}

// ───────── 1단계: 경험 발굴 · 갭 진단 · 로드맵 ─────────

export const CardDraft = z.object({
  title: z.string().describe('경험 이름 (예: 카페 아르바이트 재고 관리 개선)'),
  org: z.string().describe('소속/장소. 모르면 빈 문자열'),
  period: z.string().describe('기간. 사용자가 말하지 않았으면 빈 문자열'),
  situation: z.string(),
  action: z.string(),
  result: z.string().describe('사용자가 말한 결과만. 수치를 지어내지 말 것. 없으면 빈 문자열'),
  skills: z.array(z.string()),
  traits: z.array(z.string()).describe('이 경험이 보여주는 역량/인재상 키워드 1~3개'),
});
export type CardDraft = z.infer<typeof CardDraft>;

/** 대화로 경험 찾기의 카드. 새 카드이거나, 이미 있는 카드를 고친 전체 내용 */
export const DiscoveryCard = CardDraft.extend({
  role: z.string().describe('그 일에서 내가 맡은 역할. 사용자가 말하지 않았으면 빈 문자열'),
  criteria: z.string().optional().describe('일하며 내가 세운 기준이나 절차. 사용자가 말한 것만, 없으면 빈 문자열'),
  collab: z.string().optional().describe('함께 일한 사람(팀원, 다른 부서, 사장님)과 나눈 일. 사용자가 말한 것만, 없으면 빈 문자열'),
  link: z.string().describe('사용자가 대화나 서류에 적은 결과물 링크(포트폴리오, GitHub 등)를 그대로. 없으면 빈 문자열'),
  updates: z.string().describe('[경험 카드 목록]의 카드와 같은 경험이면 그 카드의 id를 그대로. 새 경험이면 빈 문자열'),
});
export type DiscoveryCard = z.infer<typeof DiscoveryCard>;

/** 대화로 경험 찾기의 질문 단계. 한 경험을 이 순서로 묻는다 */
export const DISCOVERY_STAGE_IDS = ['pick', 'situation', 'action', 'result', 'deepen'] as const;
export type DiscoveryStage = (typeof DISCOVERY_STAGE_IDS)[number];

/** 대화로 경험 찾기에서 답하는 방법 */
export const DISCOVERY_INPUTS = ['text', 'beforeAfter', 'choice', 'order', 'scale', 'share'] as const;
export type DiscoveryInput = (typeof DISCOVERY_INPUTS)[number];

/** 대화 중 질문 위에 그려 보이는 그림. 지원자가 말한 것만 그린다 */
export const DiscoveryVisual = z.object({
  kind: z
    .enum(['none', 'flow', 'compare', 'timeline', 'points', 'people', 'draft', 'share', 'tradeoff'])
    .describe('none=그림 없음, flow=지원자가 말한 한 일을 순서대로, compare=지원자가 말한 전과 후 숫자, timeline=서류와 카드에 있는 경험을 시기순으로 (경험 고르기 단계에서 고르게), points=지원자가 말한 문제나 계기를 짧은 조각으로, people=함께한 사람과 나눈 일, draft=지금 경험에서 지금까지 모인 상황, 한 일, 결과, share=지원자가 말한 몫이나 비율(내 몫 70% 등), tradeoff=지원자가 고른 방법과 버린 방법'),
  title: z.string().describe('그림 위 짧은 이름 (예: "재고 정리 순서"). none이면 빈 문자열'),
  steps: z.array(z.string()).describe('flow일 때 지원자가 말한 일의 순서 2~6개, 각 15자 안팎. 아니면 빈 배열'),
  compare: z
    .object({ label: z.string().describe('무엇의 숫자인지 (예: "하루 폐기량")'), before: z.string().describe('바뀌기 전 값, 지원자 말 그대로'), after: z.string().describe('바뀐 뒤 값, 지원자 말 그대로') })
    .describe('compare일 때만 채우고, 아니면 세 칸 모두 빈 문자열'),
  items: z
    .array(z.object({ when: z.string().describe('시기, 서류에 적힌 대로. 없으면 빈 문자열'), what: z.string().describe('경험 이름 20자 안팎') }))
    .describe('timeline일 때 경험 2~8개, 오래된 것부터. 아니면 빈 배열'),
  points: z.array(z.string()).describe('points일 때 지원자가 말한 문제나 계기 2~4개, 각 15자 안팎. 아니면 빈 배열'),
  people: z
    .array(z.object({ who: z.string().describe('누구 (예: "나", "사장님", "같은 조 2명")'), did: z.string().describe('맡은 일 20자 안팎') }))
    .describe('people일 때 2~5명(나 포함). 아니면 빈 배열'),
  draft: z
    .object({ situation: z.string(), action: z.string(), result: z.string() })
    .describe('draft일 때 지금까지 지원자가 말한 것만 한 줄씩. 아직 안 나온 칸은 빈 문자열. 아니면 세 칸 모두 빈 문자열'),
  parts: z
    .array(z.object({ label: z.string().describe('누구 몫이나 무엇 (예: "내 몫", "팀원 2명")'), pct: z.string().describe('지원자가 말한 비율 그대로 (예: "70%")') }))
    .describe('share일 때 2~4개, 비율은 지원자가 말한 것만. 아니면 빈 배열'),
  picked: z.object({ what: z.string().describe('고른 방법 20자 안팎'), why: z.string().describe('고른 이유, 지원자 말로. 없으면 빈 문자열') }).describe('tradeoff일 때 고른 방법. 아니면 두 칸 모두 빈 문자열'),
  dropped: z
    .array(z.object({ what: z.string().describe('버린 방법 20자 안팎'), why: z.string().describe('버린 이유, 지원자 말로. 없으면 빈 문자열') }))
    .describe('tradeoff일 때 버린 방법 1~3개. 아니면 빈 배열'),
});
export type DiscoveryVisual = z.infer<typeof DiscoveryVisual>;

export const DiscoveryTurn = z.object({
  reply: z.string().describe('사용자에게 할 다음 말. 짧은 공감 + 구체적인 질문 하나'),
  stage: z
    .enum(DISCOVERY_STAGE_IDS)
    .describe('reply의 질문이 묻는 단계. pick=어떤 경험인지(어디서, 언제, 무슨 일), situation=그때 상황과 계기, action=내가 직접 한 일과 그렇게 한 이유, result=달라진 것과 숫자, deepen=세운 기준, 함께한 사람, 버린 다른 방법'),
  topic: z.string().describe('지금 묻고 있는 경험의 짧은 이름 (예: "카페 재고 정리"). 아직 경험을 고르기 전이면 빈 문자열'),
  visual: DiscoveryVisual.describe('질문과 함께 보여 줄 그림. 그릴 것이 없으면 kind none'),
  input: z
    .enum(DISCOVERY_INPUTS)
    .describe('답하는 방법. text=글로, beforeAfter=전과 후 숫자 두 칸, choice=options 중 하나를 눌러 고르기(객관식), order=options를 일어난 순서대로 눌러 놓기, scale=low에서 high까지 다섯 칸 중 고르기, share=내 몫을 0~100%로 밀어 고르기'),
  inputLabel: z.string().describe('text가 아니면 무엇을 묻는지 짧게 (예: "하루 폐기량", "그때 어려웠던 정도", "이 일에서 내 몫"). text면 빈 문자열'),
  options: z.array(z.string()).describe('choice일 때 보기 2~5개, order일 때 순서를 정할 일 3~6개(지원자가 말한 것만, 섞어서). 아니면 빈 배열'),
  scale: z.object({ low: z.string().describe('1칸 쪽 말 (예: "쉬웠어요")'), high: z.string().describe('5칸 쪽 말 (예: "아주 어려웠어요")') }).describe('scale일 때만 채우고, 아니면 두 칸 모두 빈 문자열'),
  cards: z.array(DiscoveryCard).describe('상황, 한 일, 결과가 채워진 새 경험이나, 이번 답으로 내용이 더 채워진 기존 카드. 없으면 빈 배열'),
  suggestions: z.array(z.string()).describe('사용자가 눌러서 답할 수 있는 짧은 보기 2~4개'),
  multi: z.boolean().describe('보기를 여러 개 함께 고를 수 있으면 true. 예/아니오나 하나만 골라야 하는 질문이면 false'),
  leads: z
    .array(z.object({ title: z.string().describe('서류에 적힌 경험 이름'), cardId: z.string().describe('이 경험을 담은 카드 id. 이번에 새로 만든 카드면 new0, new1처럼 cards 순서. 없으면 빈 문자열') }))
    .describe('[지원자 서류]에 적힌 경험 목록 (최대 8개). 서류가 없으면 빈 배열'),
});
export type DiscoveryTurn = z.infer<typeof DiscoveryTurn>;

export const RoadmapPlan = z.object({
  requirements: z
    .array(
      z.object({
        text: z.string().describe('요건/인재상 한 줄'),
        kind: z.enum(['requirement', 'trait']),
        sourceQuote: z.string().nullable().describe('공고 원문에 적힌 문장을 그대로 복사. 공고에 없으면 null'),
        meaning: z.string().describe('이 요건이 실제로 원하는 것을 취준생이 알아듣게 풀어 쓴 한 문장 (예: "혼자서도 서버 하나를 끝까지 만들어 본 경험을 원해요")'),
      }),
    )
    .describe('공고 요건과 회사 인재상 5~10개'),
  gaps: z.array(
    z.object({
      target: z.string().describe('requirements[].text 중 하나'),
      coverage: z.enum(['covered', 'weak', 'none']),
      cardTitles: z.array(z.string()).describe('이 요건을 보여주는 경험 카드 제목(제공된 목록에서 그대로)'),
      comment: z.string(),
    }),
  ),
  quests: z
    .array(
      z.object({
        title: z.string().describe('행동과 결과물이 드러나는 구체적인 할 일 (예: "SQLD 자격증 따기", "주문 API 미니 프로젝트를 만들어 GitHub에 올리기", "동아리에서 발표 1번 해 보기")'),
        doneWhen: z.string().describe('무엇을 내면 끝인지 (예: "합격한 자격증 이름과 날짜", "저장소 링크와 README", "발표 후기 글")'),
        why: z.string().describe('왜 이 과제가 이 회사와 직무에 도움이 되는지 한두 문장'),
        category: z.enum(['cert', 'study', 'portfolio', 'practice', 'experience']),
        target: z.string().describe('이 과제가 채우는 requirements[].text'),
        sourceQuote: z.string().nullable().describe('필수 요건에서 나온 과제면 공고 원문 문장 그대로, 아니면 null'),
        links: z.array(z.object({ title: z.string(), url: z.string() })).describe('공식 사이트 등 외부 링크 0~2개. 확실한 URL만'),
        effort: z.string().describe('예상 소요 (예: 2주, 하루)'),
        round: z.enum(['서류', '인적성', '면접']).describe('이 과제가 가장 도움이 되는 전형 단계'),
      }),
    )
    .describe('3~7개, 중요한 순서'),
});
export type RoadmapPlan = z.infer<typeof RoadmapPlan>;

// ───────── 2단계: 역질문 ─────────

export const ReverseQuestions = z.object({
  items: z
    .array(
      z.object({
        question: z.string().describe('면접 끝에 지원자가 할 질문. 공손하고 구체적으로'),
        why: z.string().describe('이 질문이 좋은 인상을 주는 이유 한 문장'),
      }),
    )
    .describe('5개'),
});
export type ReverseQuestions = z.infer<typeof ReverseQuestions>;

// ───────── 2단계: 내 답변 버전 · 자소서 예상 질문 ─────────

export const AnswerVersion = z.object({
  text: z.string().describe('지원자가 그대로 소리 내어 말할 수 있는 답변. 지원자의 평소 말투를 살리고 사실만 사용'),
  keywords: z.array(z.string()).describe('외우지 않고 떠올릴 키워드 3~5개'),
  usedCards: z.array(z.string()).describe('사용한 경험 카드 제목'),
});
export type AnswerVersion = z.infer<typeof AnswerVersion>;

export const DocFollowUps = z.object({
  items: z.array(
    z.object({
      sentence: z.string().describe('자소서나 이력서에서 그대로 인용한 문장'),
      question: z.string().describe('면접관이 이 문장을 보고 물을 꼬리질문'),
      prepare: z.string().describe('대비할 점 한두 문장 (사실 확인, 숫자 준비 등)'),
    }),
  ).describe('5~8개, 면접관이 가장 물을 만한 순서'),
  readiness: z
    .object({
      complete: z.boolean().describe('이 회사와 직무 면접을 준비할 만큼 서류 내용이 채워졌는지. 분량이 아니라 구체적인 경험, 역할, 결과가 있는지로 판단'),
      note: z.string().describe('지원자에게 건넬 한 문장. 덜 채워졌다면 무엇이 비었는지 쉽게'),
      missing: z.array(z.string()).describe('덜 채워졌을 때 더 채우면 좋은 내용 1~3개 (예: "결제 화면 개편에서 내가 맡은 역할"). 다 채워졌으면 빈 배열'),
    })
    .describe('서류 완성도 판단'),
});
export type DocFollowUps = z.infer<typeof DocFollowUps>;


// ───────── 2단계: 토론 면접 ─────────

export const DebateSetup = z.object({
  topic: z.string().describe('토론 주제 한 문장 (찬반이 갈리거나 해결책을 고르는 주제)'),
  background: z.string().describe('사회자가 읽어 줄 배경 설명 2~3문장'),
  participants: z
    .array(
      z.object({
        name: z.string().describe('참가자 이름 (예: 지원자 A)'),
        stance: z.string().describe('이 참가자의 입장 한 문장'),
        personality: z.string().describe('말하는 성격 (예: 이유를 따져 물음, 남의 말을 자주 끊음, 조용히 동의함)'),
      }),
    )
    .describe('AI가 맡을 다른 지원자 3명. 입장과 성격이 서로 다르게'),
});
export type DebateSetup = z.infer<typeof DebateSetup>;

export const DebateTurn = z.object({
  utterance: z.string().describe('이 참가자가 지금 할 말. 말로 하듯 2~4문장'),
});

export const DebateFeedback = z.object({
  score: z.number().describe('0~100'),
  summary: z.string(),
  listening: z.object({ level: z.enum(['strong', 'partial', 'missing']), comment: z.string() }).describe('다른 사람 말을 받아서 이어 갔는지'),
  logic: z.object({ level: z.enum(['strong', 'partial', 'missing']), comment: z.string() }).describe('주장과 이유가 분명했는지'),
  collaboration: z.object({ level: z.enum(['strong', 'partial', 'missing']), comment: z.string() }).describe('갈등을 키우지 않고 합의로 이끌었는지'),
  leadership: z.object({ level: z.enum(['strong', 'partial', 'missing']), comment: z.string() }).describe('흐름을 정리하거나 방향을 제시했는지'),
  bestLine: z.string().describe('지원자 발언 중 가장 좋았던 문장 그대로 인용. 없으면 빈 문자열'),
  improvements: z.array(z.string()).describe('다음 토론에서 바꿀 점 2~3개'),
});
export type DebateFeedback = z.infer<typeof DebateFeedback>;

/** 그림으로 올린 채용공고를 글로 옮긴 결과 */
export const PostingFromImage = z.object({
  text: z
    .string()
    .describe('공고 내용을 글로 옮긴 것. [주요 업무], [자격요건], [우대사항], [채용 절차], [복지와 혜택] 머리글로 나누고, 그림에 적힌 문장을 바꾸지 말고 그대로 옮긴다. 그림에 없는 내용은 쓰지 않는다'),
  positions: z
    .array(
      z.object({
        title: z.string().describe('모집 직무 이름'),
        department: z.string().describe('부서나 사업부. 없으면 빈 문자열'),
        career: z.string().describe('신입, 경력 3년 이상 등. 없으면 빈 문자열'),
        location: z.string().describe('근무지. 없으면 빈 문자열'),
      }),
    )
    .describe('한 공고에 여러 직무를 함께 뽑으면 직무마다 하나씩. 한 직무면 하나'),
});
export type PostingFromImage = z.infer<typeof PostingFromImage>;

// ───────── 양식 맞춤 다시 쓰기 ─────────

/** 붙여 넣은 양식 글이나 양식 사진에서 나눈 문항 */
export const FormQuestions = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().describe('양식에 적힌 문항을 그대로. 문항 번호와 글자 수 안내는 빼고'),
        limit: z.number().describe('글자 수 제한. 양식에 없으면 0'),
        unit: z.enum(['withSpaces', 'withoutSpaces']).describe('"공백 제외"라고 적혀 있으면 withoutSpaces, 그 밖에는 withSpaces'),
        min: z.number().describe('최소 글자 수. "최소 300자"처럼 적혀 있을 때만, 없으면 0'),
        limitText: z.string().describe('양식에 적힌 글자 수 안내를 그대로 (예: "1000 bytes", "최소 300자, 최대 700자"). 없으면 빈 문자열'),
      }),
    )
    .describe('양식에 나온 순서대로. 이름, 연락처, 학력 같은 인적 사항 칸은 빼고 글로 답하는 문항만'),
});
export type FormQuestions = z.infer<typeof FormQuestions>;

/** 양식 문항마다 다시 쓴 답. 지원자가 준 사실만 쓰고, 모자란 문항은 무엇이 더 필요한지 알려 준다 */
export const FormRewriteDraft = z.object({
  items: z
    .array(
      z.object({
        question: z.string().describe('받은 문항 그대로'),
        text: z.string().describe('문항에 대한 답. 지원자 자료에 있는 사실만, 글자 수 제한 안에서. 쓸 자료가 없으면 빈 문자열'),
        usedFacts: z.array(z.string()).describe('답에 쓴 경험 카드 제목이나 이력서 항목 이름'),
        missing: z.string().describe('이 문항에 더 필요한 경험이나 사실 한 문장. 충분하면 빈 문자열'),
      }),
    )
    .describe('받은 문항마다 하나씩, 같은 순서로'),
});
export type FormRewriteDraft = z.infer<typeof FormRewriteDraft>;
