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
  companySummary: z.string().describe('회사/사업 한두 문장 요약'),
  talentTraits: z
    .array(
      z.object({
        trait: z.string().describe('인재상 키워드 (예: 주도성)'),
        description: z.string(),
        evidence: z.string().describe('근거 문장 또는 요약. 근거가 없으면 "일반적 직무 요구 기반 추정"이라고 명시'),
        verified: z.boolean().describe('회사/공고 공식 자료로 확인된 경우 true'),
      }),
    )
    .describe('3~6개'),
  roleExpectations: z.array(z.string()).describe('해당 직무에서 기대하는 역량 3~6개'),
  pastQuestions: z
    .array(
      z.object({
        question: z.string(),
        source: z.string().describe('출처 이름 또는 "사용자 입력"'),
      }),
    )
    .describe('확인된 기출/후기 질문. 없으면 빈 배열. 만들어내지 말 것'),
  sources: z.array(SourceRef),
  caveats: z.string().describe('정보의 한계, 추정이 포함된 부분'),
});
export type CompanyInsight = z.infer<typeof CompanyInsight>;

export const QuestionCategory = z.enum(['intro', 'motivation', 'experience', 'technical', 'culture', 'situation', 'past']);
export type QuestionCategory = z.infer<typeof QuestionCategory>;

export const InterviewQuestion = z.object({
  id: z.string(),
  text: z.string(),
  category: QuestionCategory,
  intent: z.string().describe('면접관이 이 질문으로 확인하려는 것'),
  traitsProbed: z.array(z.string()).describe('확인하려는 인재상/역량 키워드'),
  timeLimitSec: z.number().describe('권장 답변 시간(초). 자기소개 60~90, 일반 60~120'),
  fromPastQuestion: z.boolean().describe('기출/후기 질문을 바탕으로 했으면 true'),
});
export type InterviewQuestion = z.infer<typeof InterviewQuestion>;

export const QuestionSet = z.object({
  questions: z.array(InterviewQuestion),
});
export type QuestionSet = z.infer<typeof QuestionSet>;

export const AnswerFeedback = z.object({
  contentScore: z.number().describe('내용 점수 0~100'),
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
    soundsMemorized: z.boolean().describe('문어체·외운 글을 읽는 듯한 답변이면 true'),
    comment: z.string(),
  }),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()).describe('우선순위 순 보강점'),
  improvedAnswer: z.string().describe('사용자가 말한 사실만 사용한 개선 답변 예시. 없는 경력/수치를 만들지 말 것'),
  followUpQuestion: z.string().nullable().describe('실제 면접관이 이어서 물을 꼬리질문. 필요 없으면 null'),
});
export type AnswerFeedback = z.infer<typeof AnswerFeedback>;

export const SessionSummary = z.object({
  overallScore: z.number().describe('0~100'),
  headline: z.string().describe('한 줄 총평'),
  topPriorities: z.array(z.string()).describe('다음 연습까지 고칠 3가지, 구체적으로'),
  traitCoverage: z.array(
    z.object({
      trait: z.string(),
      level: z.enum(['strong', 'partial', 'missing', 'conflict']),
      comment: z.string(),
    }),
  ),
  deliveryComment: z.string().describe('말버릇·속도·시간관리 종합'),
  nextPracticePlan: z.array(z.string()),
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
