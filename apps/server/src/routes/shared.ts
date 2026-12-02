import sharp from 'sharp';
import { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { structureContext, QuestionCategory, type ProviderId } from '@cc/core';
import { AnthropicApiProvider } from '../providers/anthropic-api.ts';
import { DeepSeekProvider } from '../providers/deepseek-api.ts';
import { OpenRouterProvider } from '../providers/openrouter-api.ts';
import { ChatGPTSubscriptionProvider, ClaudeSubscriptionProvider } from '../providers/subscription-cli.ts';
import { isPublic } from '../security.ts';
import { ProviderError, type AIProvider, type StructuredTask } from '../providers/types.ts';
import { begin, metered, planState, verifyPass } from '../plan.ts';
import { ENGLISH_SYSTEM_NOTE } from '../english.ts';
import { SYSTEM_COACH } from '../prompts.ts';

export const providers: Record<Exclude<ProviderId, 'demo'>, AIProvider> = {
  'claude-subscription': new ClaudeSubscriptionProvider(),
  'chatgpt-subscription': new ChatGPTSubscriptionProvider(),
  // 커리어센터 AI: OpenRouter 키가 있으면 OpenRouter, 다음은 DeepSeek 직접, 둘 다 없으면 Claude API (id는 저장값 호환을 위해 그대로)
  'anthropic-api': process.env.OPENROUTER_API_KEY ? new OpenRouterProvider() : process.env.DEEPSEEK_API_KEY ? new DeepSeekProvider() : new AnthropicApiProvider(),
};

export const NEED_AI = 'AI 구독을 먼저 골라 주세요. 설정에서 고를 수 있어요.';
export const TIRED = '이번 주 AI 연습을 다 썼어요. 월요일 0시에 다시 차요. 그동안 말하기 연습과 인적성은 그대로 할 수 있어요.';
/**
 * 이미 시작한 모의면접과 대화를 이어 가는 요청. 몫이 떨어져도 끝까지 마치게 한다 (plan.ts admit).
 * 질문을 받은 뒤의 답변 평가, 꼬리질문, 마무리 정리, 두 번째 말부터의 경험 찾기 대화, 시작한 토론
 */
export const CONTINUES: Record<string, (body: Record<string, unknown>) => boolean> = {
  '/api/evaluate': () => true,
  '/api/follow-up': () => true,
  '/api/summary': () => true,
  // 면접 끝 역질문 차례의 면접관 답
  '/api/reverse-answer': () => true,
  '/api/discovery': (b) => Array.isArray(b.messages) && b.messages.length > 0,
  '/api/debate/turn': () => true,
  '/api/debate/evaluate': () => true,
  // PT 면접의 주제 묶음과 발표 뒤 질의응답은 질문을 받은 뒤의 일이다
  '/api/pt/topic': () => true,
  '/api/pt/qna': () => true,
  // 영업 롤플레이는 상황을 받은 뒤의 고객 대사와 결과까지 끝까지 마친다
  '/api/roleplay/turn': () => true,
  '/api/roleplay/review': () => true,
  // 성과 숫자 털기: 첫 질문 뒤의 꼬리질문과 정리는 끝까지
  '/api/number-drill/next': (b) => Array.isArray(b.turns) && b.turns.length > 0,
  '/api/number-drill/wrap': () => true,
  // 연봉 이야기 연습: 첫마디 뒤의 꼬리 대사와 결과는 끝까지
  '/api/salary/turn': (b) => Array.isArray(b.history) && b.history.length > 0,
  '/api/salary/review': () => true,
  // 1분 답 만들기: 첫 답 뒤의 질문과 1분 답 정리는 끝까지
  '/api/story/next': () => true,
  '/api/story/draft': () => true,
  // 조별 인성면접: 질문과 다른 지원자 답을 받은 뒤의 돌아보기는 끝까지
  '/api/group/review': () => true,
};

/** 서버가 받는 면접관 스타일. 화면과 맞춘 계약: warm, deep, poker, pressure */
export const INTERVIEWER_STYLES = ['warm', 'deep', 'poker', 'pressure'] as const;
const InterviewerStyleInput = z.enum(INTERVIEWER_STYLES).optional();

export const ProviderIdSchema = z.enum(['claude-subscription', 'chatgpt-subscription', 'anthropic-api', 'demo']);
export const Target = z.object({
  company: z.string().min(1).max(200),
  role: z.string().min(1).max(200),
  jobPostingText: z.string().max(40000).default(''),
  extraNotes: z.string().max(20000).default(''),
  interviewType: z.enum(['personality', 'technical', 'mixed']).default('mixed'),
  // 모의면접 세 갈래: 인재상, 직무, 내 서류 중심. 없으면 섞어서
  focus: z.enum(['talent', 'role', 'resume']).optional(),
  questionCount: z.number().int().min(1).max(12).default(6),
  interviewerStyle: InterviewerStyleInput,
  format: z.enum(['one', 'pt', 'panel', 'exec', 'ai']).optional(),
  // 영어로 답하기 연습이면 'en'. 없으면 한국어
  language: z.enum(['ko', 'en']).optional(),
  // 내 코드로 기술면접이면 지원자가 고른 코드 묶음 (꼬리질문과 평가 때 본다)
  codeContext: z.string().max(40000).optional(),
  // 내 화면으로 포트폴리오 면접이면 화면 설명 (꼬리질문과 평가 때 본다)
  screenContext: z.string().max(8000).optional(),
  // 외국인 지원자 질문 연습이면 true (꼬리질문과 평가가 문법보다 뜻이 통했는지, 되물어 확인했는지를 본다)
  foreignApplicant: z.boolean().optional(),
  // 경험으로 만든 1분 답 연습이면 그 1분 답과 말한 사실 (평가 때 고칠 점을 하나만)
  storyContext: z.string().max(8000).optional(),
  // 구조를 글로 적고 묻기면 지원자가 적은 클래스와 부르는 방향 (꼬리질문과 평가 때 본다)
  structureContext: z.string().max(4000).optional(),
});
/** 영어 연습이면 코치 원칙 뒤에 영어 규칙을 붙인다 */
export const systemFor = (t: { language?: 'ko' | 'en' }) => (t.language === 'en' ? SYSTEM_COACH + ENGLISH_SYSTEM_NOTE : SYSTEM_COACH);


/** 이 신호를 모든 AI 요청에 붙인 제공자 (화면이 끊으면 AI 요청도 멈춘다) */
export function withSignal(provider: AIProvider, signal: AbortSignal): AIProvider {
  return {
    id: provider.id,
    status: () => provider.status(),
    run: <S extends z.ZodType>(task: StructuredTask<S>) => provider.run({ ...task, signal: task.signal ?? signal }),
  };
}

export const BUSY = '지금 돌아가는 AI 일이 많아요. 하나가 끝나면 다시 해 주세요.';

export const route =
  <T extends z.ZodType>(schema: T, handler: (body: z.infer<T>, provider: AIProvider) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    // 답을 보내기 전에 화면이 연결을 끊으면 AI 요청을 멈춘다.
    // req의 'close'는 본문을 다 읽으면 바로 오므로(Node 18+) res의 'close'에서 아직 다 보내지 않았는지 본다
    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) ac.abort();
    };
    res.on('close', onClose);
    try {
      const body = schema.parse(req.body);
      const id = (body as { provider: ProviderId }).provider;
      // AI는 구독을 고른 뒤에만 쓴다. 고르기 전(demo)이거나, 공개 모드에서 서버 키 AI를 고르면 받지 않는다
      if (id === 'demo') throw new ProviderError(NEED_AI, 403);
      const provider = withSignal(providers[id], ac.signal);
      // 테스트용: 공개 서버의 ChatGPT 구독은 커리어센터 구독 이용권이 있는 기기만 쓴다 (사용량은 세지 않는다)
      if (provider.id === 'chatgpt-subscription' && isPublic()) {
        const pass = await verifyPass(req.get('x-cc-pass'));
        const plan = pass ? await planState(pass) : null;
        if (!plan || plan.limitTokens === 0) throw new ProviderError('이 서버에서 ChatGPT를 쓰려면 커리어센터 구독이 필요해요. 나 화면의 구독에서 시작해 주세요.', 403, 'need-plan');
      }
      if (provider.id !== 'anthropic-api') {
        const out = await handler(body, provider);
        if (!ac.signal.aborted) res.json(out);
        return;
      }
      // 커리어센터 AI는 커리어센터 구독의 주간 한도 안에서만 쓴다. 받을 때 값을 잡아 두고, 끝나면 쓴 만큼으로 바꾼다
      const pass = await verifyPass(req.get('x-cc-pass'));
      const ticket = pass ? await begin(pass, CONTINUES[req.path]?.(body as Record<string, unknown>) ?? false) : ({ verdict: 'need-plan' } as const);
      if (ticket.verdict !== 'ok') {
        if (ticket.verdict === 'tired') throw new ProviderError(TIRED, 402, 'tired');
        if (ticket.verdict === 'busy') throw new ProviderError(BUSY, 429);
        throw new ProviderError('커리어센터 AI는 구독하면 쓸 수 있어요. 나 화면의 구독에서 시작해 주세요.', 403, 'need-plan');
      }
      const out = await metered(() => handler(body, provider), ticket.settle);
      if (!ac.signal.aborted) res.json(out);
    } catch (err) {
      // 화면이 이미 떠났으면 보낼 곳이 없다
      if (ac.signal.aborted) return;
      next(err);
    } finally {
      res.off('close', onClose);
    }
  };

// 프롬프트에 들어가는 질문, 말하기 지표, 답변 기록. 필요한 필드만 길이를 정해 받는다
export const num = (max = 1e6) => z.number().finite().min(-max).max(max).default(0);
export const QuestionInput = z.object({
  id: z.string().max(80),
  text: z.string().min(1).max(1000),
  category: QuestionCategory.catch('experience'),
  intent: z.string().max(1000).default(''),
  traitsProbed: z.array(z.string().max(200)).max(20).default([]),
  timeLimitSec: z.number().finite().min(0).max(1200).default(90),
  fromPastQuestion: z.boolean().default(false),
  basis: z.string().max(1000).nullable().default(null),
  askedBy: z.string().max(200).nullable().default(null),
  // AI 면접의 가치관 고르기 두 선택지 (평가가 무엇을 골랐는지 본다)
  choices: z.array(z.string().max(100)).max(2).nullable().optional(),
});
export const MetricsInput = z.object({
  wordsMeasured: z.boolean().optional(),
  measured: z.boolean().optional(),
  durationSec: num(),
  timeLimitSec: num(),
  timeStatus: z.enum(['too-short', 'ok', 'over']).catch('ok'),
  overBySec: num(),
  charCount: num(),
  syllablesPerMin: num(),
  paceStatus: z.enum(['slow', 'ok', 'fast']).catch('ok'),
  fillers: z.array(z.object({ word: z.string().max(40), count: num() })).max(40).default([]),
  fillerTotal: num(),
  fillerPerMin: num(),
  repetitions: z.array(z.string().max(200)).max(50).default([]),
  longPauses: num(),
  shortPauses: num(),
  longestPauseSec: num(),
  startLatencySec: num(),
  hedgeCount: num(),
  // 떨림(jitterPct, shimmerDb, lateTremor)은 예전 기록에 없어서 선택 칸이다
  prosody: z
    .object({
      pitchSpreadSt: num(),
      monotone: z.boolean(),
      phrases: num(),
      trailedPhrases: num(),
      trailOff: z.boolean(),
      jitterPct: num(100).optional().catch(undefined),
      shimmerDb: num(100).optional().catch(undefined),
      lateTremor: z.boolean().optional().catch(undefined),
    })
    .optional(),
  // 화상면접 연습의 카메라 값(cameraForCoach가 고른 숫자). 참고값이라 모양이 틀리면 버리고 평가는 이어 간다.
  // 흐름(timeline)과 칸별 값은 받지 않는다: 앱이 보내지 않고, 와도 빈 값으로 둔다
  camera: z
    .object({
      v: z.literal(1).catch(1),
      intervalMs: num().default(200),
      frames: num(),
      measuredSec: num(),
      calibrated: z.boolean(),
      faceSec: num(),
      awaySec: num(),
      cameraRatio: z.number().finite().min(0).max(1).nullable(),
      lowRatio: z.number().finite().min(0).max(1).nullable(),
      sideRatio: z.number().finite().min(0).max(1).nullable(),
      headDownSec: num(),
      longestHeadDownSec: num(),
      smileMean: z.number().finite().min(0).max(1).nullable(),
      expressionRange: z.number().finite().min(0).max(1).nullable(),
      timeline: z.object({ binMs: num(), looking: z.array(z.number().nullable()).max(0) }).catch({ binMs: 0, looking: [] }),
    })
    .optional()
    .catch(undefined),
  language: z
    .object({ sentences: num(), longSentences: num(), conjunctions: z.array(z.object({ word: z.string().max(40), count: num() })).max(40).default([]), conjunctionTotal: num(), hedgeCount: num() })
    .optional(),
  lang: z.literal('en').optional(),
  wordsPerMin: num().optional(),
  deliveryScore: num(),
  notes: z.array(z.string().max(500)).max(20).default([]),
});
// 말로 한 답의 받아쓰기 조각 시간과 끊김. 외운 듯 빨라진 구간을 잴 때만 쓴다
export const SegmentsInput = z.array(z.object({ text: z.string().max(2000), startMs: num(1e8), endMs: num(1e8) })).max(600).optional().catch(undefined);
export const PausesInput = z.array(z.object({ startMs: num(1e8), durationMs: num(1e8) })).max(600).optional().catch(undefined);
export const AnswerInput = z.object({
  question: QuestionInput,
  transcript: z.string().max(20000),
  typed: z.boolean().optional(),
  metrics: MetricsInput,
  segments: SegmentsInput,
  pauses: PausesInput,
  feedback: z
    .object({ contentScore: num(1000), deliveryScore: num(1000), fitScore: num(1000), improvements: z.array(z.string().max(1000)).max(20).default([]) })
    .optional(),
});

/** AI에 넘기는 그림의 가로 상한. 더 크면 줄인다 (긴 그림은 가로를 맞춘 뒤 자른다) */
export const MAX_IMAGE_SIDE = 2000;

/**
 * 세로로 긴 공고와 양식 그림을 AI가 읽을 수 있는 높이로 자른다.
 * 휴대폰 사진은 EXIF 방향대로 먼저 돌리고, 너무 큰 그림은 줄인다. 크기는 돌린 뒤 기준으로 잰다
 */
export async function sliceTall(img: { data: Buffer; mediaType: string }): Promise<{ data: Buffer; mediaType: string }[]> {
  try {
    const meta = await sharp(img.data).metadata();
    const turned = (meta.orientation ?? 1) >= 5;
    const w0 = (turned ? meta.height : meta.width) ?? 0;
    const h0 = (turned ? meta.width : meta.height) ?? 0;
    if (!w0 || !h0) return [img];
    const tall = h0 > w0 * 1.6;
    const rotate = (meta.orientation ?? 1) > 1;
    // 긴 그림은 가로만, 아니면 긴 쪽을 상한에 맞춘다
    const shrink = tall ? w0 > MAX_IMAGE_SIDE : Math.max(w0, h0) > MAX_IMAGE_SIDE;
    let base = img;
    let w = w0;
    let h = h0;
    if (rotate || shrink) {
      const { data, info } = await sharp(img.data)
        .rotate()
        .resize(tall ? { width: MAX_IMAGE_SIDE, withoutEnlargement: true } : { width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 88 })
        .toBuffer({ resolveWithObject: true });
      base = { data, mediaType: 'image/jpeg' };
      w = info.width;
      h = info.height;
    }
    if (!tall) return [base];
    const step = Math.round(w * 1.3);
    const overlap = 60;
    const out: { data: Buffer; mediaType: string }[] = [];
    for (let top = 0; top < h && out.length < 10; top += step - overlap) {
      const height = Math.min(step, h - top);
      if (height < 40) break;
      out.push({ data: await sharp(base.data).extract({ left: 0, top, width: w, height }).jpeg({ quality: 88 }).toBuffer(), mediaType: 'image/jpeg' });
    }
    return out;
  } catch {
    return [img];
  }
}

/** 올린 양식 사진과 화면 그림 (서류 양식 나누기, 내 화면으로 포트폴리오 면접) */
export const FormImage = z.string().max(4_000_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
// ChatGPT 구독은 테스트 전용이라 리포트 생성에는 쓰지 않는다 (지원 돌아보기, 떨어진 서류 돌아보기)
export const RetroProvider = ProviderIdSchema.refine((id) => id !== 'chatgpt-subscription', '돌아보기는 ChatGPT로 만들 수 없어요. 설정에서 다른 AI를 골라 주세요.');
