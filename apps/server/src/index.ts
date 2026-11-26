import 'dotenv/config';
import sharp from 'sharp';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PtQna, PtTopic, ptDefaults } from '@cc/core';
import { needsCut, roleplayStats, SALARY_MAX_TURNS, SalaryAsker, SalaryScene } from '@cc/core';
import { factBasis } from '@cc/core';
import { PROBE_KINDS, ProbeMapAi } from '@cc/core';
import { CODE_FILE_MAX, CODE_PICK_MAX, CODE_TOTAL_MAX, CodeQuestions, parseStructure, STRUCTURE_MAX_CHARS, structureContext, StructureQuestions, DebriefReview, SCREEN_MAX, ScreenQuestions, NumberAngle, NumberDrillNext, NumberDrillWrap, GroupReview, GroupSetup, StoryDraft, StoryGoal, StoryNext, STORY_MAX_TURNS } from '@cc/core';
import { localDay, JobInterest, PostingFromImage, QuestionCategory, AnswerFeedback, AnswerVersion, FollowUp, CardDraft, DebateFeedback, DebateSetup, DebateTurn, DocFollowUps, CompanyInsight, DiscoveryTurn, QuestionSet, FormQuestions, FormRewriteDraft, TailorReview, CompanyFit, DocReview, LetterImport, ReverseQuestions, RoadmapPlan, SessionSummary, type ProviderId } from '@cc/core';
import { AnthropicApiProvider, MODEL as CLAUDE_MODEL } from './providers/anthropic-api.ts';
import { DeepSeekProvider, MODEL as DEEPSEEK_MODEL } from './providers/deepseek-api.ts';
import { OpenRouterProvider, MODEL as OPENROUTER_MODEL } from './providers/openrouter-api.ts';
import { ChatGPTSubscriptionProvider, ClaudeSubscriptionProvider } from './providers/subscription-cli.ts';
import { hostGuard, isPublic, LIMITS, rateLimit, rateLimitEnabled } from './security.ts';
import { companyChecked, homepageFor, learnHomepage, logoFor } from './logos.ts';
import { cleanFeedback, cleanFormQuestions, cleanFormRewrite, cleanInsight, cleanQuestions, cleanRoadmap, cleanSummary } from './postprocess.ts';
import { isGenericFix } from './postprocess.ts';
import { cleanDiscoveryTurn } from './discovery.ts';
import { sharpenTopFixNote } from './prompts.ts';
import { ProviderError, type AIProvider } from './providers/types.ts';
import { synthesize, transcribe, voiceStatus } from './voice.ts';
import { analyzeMorphemes, morphAvailable, warmLocalSpeech } from './local-speech.ts';
import { admit, chargeUsage, grant, issuePass, metered, planState, PRODUCT_IDS, products, setCanceled, setCostModel, setVoiceEngines, testPurchaseOpen, useTicket, verifyPass } from './plan.ts';
import { getVault, putVault, VaultBody, VaultId } from './sync.ts';
import { peerRouter } from './peerQuestions.ts';
import { lookupCompany } from './company/index.ts';
import { trackUserRequests, warmFromJobs } from './warm/index.ts';
import { researchFacts, withFactSources, withPerformance } from './researchFacts.ts';
import { fixQuestionTalk, QuestionRewrite } from './questionStyle.ts';
import { checkEnglishIntro, ENGLISH_SUMMARY_NOTE, ENGLISH_SYSTEM_NOTE, englishEvaluatePrompt, englishFollowUpPrompt, englishIntroPrompt, englishProbeQuestion, englishQuestionsPrompt } from './english.ts';
import { cleanCompanyReport, CompanyReport, companyReportPrompt, SYSTEM_COMPANY_REPORT, unknownCompanyPrompt } from './company/report.ts';
import { careerBoardJobs, companyJobs, jobDetail, learnLogo, originalOf, recommendJobs, searchJobs, yioStatus } from './yio.ts';
import { NotifyPrefsSchema, publicKey, PushSubscriptionSchema, Reminder, sendTest, setInterest, setReminders, startScheduler, subscribe, unsubscribe } from './push.ts';
import { cleanTailor, tailorPrompt } from './tailor.ts';
import { cleanDocReview, docReviewPrompt, SYSTEM_DOC_REVIEW } from './docReview.ts';
import { cleanProbeMap, probeMapPrompt } from './probeMap.ts';
import { cleanLetterImport, letterImportPrompt, MAX_IMPORT_CHARS } from './letterImport.ts';
import { cleanTough, SYSTEM_TOUGH, toughPrompt, ToughQuestions } from './tough.ts';
import { cleanSalaryLine, cleanSalaryReview, salaryReviewPrompt, salaryTurnPrompt, SalaryInterviewerLine, SalaryReview, SYSTEM_SALARY_INTERVIEWER, SYSTEM_SALARY_REVIEW } from './salaryTalk.ts';
import { cleanGapAnswer, GapAnswer, gapPrompt, SYSTEM_GAP } from './gapAnswer.ts';
import { cleanNumberNext, cleanNumberWrap, numberNextPrompt, numberWrapPrompt, SYSTEM_NUMBERS } from './numberDrill.ts';
import { cleanCodeQuestionsOut, cleanStructureQuestionsOut, codeQuestionsPrompt, structureQuestionsPrompt, SYSTEM_CODE } from './codeAsk.ts';
import { cleanDebriefReviewOut, debriefReviewPrompt, SYSTEM_DEBRIEF } from './debriefTalk.ts';
import { cleanScreenQuestionsOut, screenQuestionsPrompt, SYSTEM_SCREEN } from './screenAsk.ts';
import { cleanCompanyFit, companyFitPrompt, SYSTEM_FIT } from './companyFit.ts';
import { cleanStoryDraft, cleanStoryNext, oneFix, storyDraftPrompt, storyNextPrompt, SYSTEM_STORY } from './storyDig.ts';
import { cleanGroupReview, cleanGroupSetupOut, groupReviewPrompt, groupSetupPrompt, SYSTEM_GROUP } from './groupInterview.ts';
import { cleanRoleplayReview, cleanRoleplaySetup, roleplayReviewPrompt, roleplaySetupPrompt, runRoleplayTurn, RoleplayReview, RoleplaySetup, SYSTEM_ROLEPLAY_REVIEW, SYSTEM_ROLEPLAY_SETUP } from './roleplay.ts';
import { cleanRetroQuestions, cleanRetroReport, retroQuestionsPrompt, retroReportPrompt, RetroQuestions, RetroReport, SYSTEM_RETRO } from './retro.ts';
import { FollowUpProbe, probeToReplace } from '@cc/core';
import { cleanFollowUp } from './followUp.ts';
import { ptQnaPrompt, ptTopicPrompt } from './prompts.ts';
import { answerVersionPrompt, formRewritePrompt, formSplitPrompt, debateEvaluatePrompt, debateSetupPrompt, debateTurnPrompt, docFollowUpsPrompt, discoveryPrompt, evaluatePrompt, followUpPrompt, questCardPrompt, questionsPrompt, researchPrompt, reverseQuestionsPrompt, roadmapPrompt, summaryPrompt, SYSTEM_COACH } from './prompts.ts';

const providers: Record<Exclude<ProviderId, 'demo'>, AIProvider> = {
  'claude-subscription': new ClaudeSubscriptionProvider(),
  'chatgpt-subscription': new ChatGPTSubscriptionProvider(),
  // 커리어센터 AI: OpenRouter 키가 있으면 OpenRouter, 다음은 DeepSeek 직접, 둘 다 없으면 Claude API (id는 저장값 호환을 위해 그대로)
  'anthropic-api': process.env.OPENROUTER_API_KEY ? new OpenRouterProvider() : process.env.DEEPSEEK_API_KEY ? new DeepSeekProvider() : new AnthropicApiProvider(),
};

const NEED_AI = 'AI 구독을 먼저 골라 주세요. 설정에서 고를 수 있어요.';
// 남은 몫을 모의면접 횟수로 셀 때 커리어센터 AI가 실제로 쓰는 모델 값으로 센다
setCostModel(process.env.OPENROUTER_API_KEY ? OPENROUTER_MODEL() : process.env.DEEPSEEK_API_KEY ? DEEPSEEK_MODEL() : CLAUDE_MODEL);
// 모의면접 한 번 값에는 지금 서버가 쓰는 읽어주기와 받아쓰기 값도 들어간다
setVoiceEngines(voiceStatus);
const TIRED = '이번 주 AI 연습을 다 썼어요. 월요일 0시에 다시 차요. 그동안 말하기 연습과 인적성은 그대로 할 수 있어요.';
/**
 * 이미 시작한 모의면접과 대화를 이어 가는 요청. 몫이 떨어져도 끝까지 마치게 한다 (plan.ts admit).
 * 질문을 받은 뒤의 답변 평가, 꼬리질문, 마무리 정리, 두 번째 말부터의 경험 찾기 대화, 시작한 토론
 */
const CONTINUES: Record<string, (body: Record<string, unknown>) => boolean> = {
  '/api/evaluate': () => true,
  '/api/follow-up': () => true,
  '/api/summary': () => true,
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

const ProviderIdSchema = z.enum(['claude-subscription', 'chatgpt-subscription', 'anthropic-api', 'demo']);
const Target = z.object({
  company: z.string().min(1).max(200),
  role: z.string().min(1).max(200),
  jobPostingText: z.string().max(40000).default(''),
  extraNotes: z.string().max(20000).default(''),
  interviewType: z.enum(['personality', 'technical', 'mixed']).default('mixed'),
  questionCount: z.number().int().min(1).max(12).default(6),
  interviewerStyle: z.enum(['warm', 'deep', 'poker']).optional(),
  format: z.enum(['one', 'pt', 'panel', 'exec']).optional(),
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
const systemFor = (t: { language?: 'ko' | 'en' }) => (t.language === 'en' ? SYSTEM_COACH + ENGLISH_SYSTEM_NOTE : SYSTEM_COACH);

export const app = express();
// 리버스 프록시 뒤에 둘 때 실제 IP를 읽으려면 CC_TRUST_PROXY를 설정한다 (예: 1, loopback)
if (process.env.CC_TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.CC_TRUST_PROXY) ? Number(process.env.CC_TRUST_PROXY) : process.env.CC_TRUST_PROXY);
// DNS 리바인딩 대비: 루프백 이름과 CC_ALLOWED_HOSTS에 적은 이름으로 온 요청만 받는다
app.use(hostGuard);
// 캐시 데우기는 사용자 요청이 없을 때만 돈다 (켜져 있을 때만 센다)
app.use('/api', trackUserRequests);
app.use('/api/sync', express.json({ limit: '9mb' }));
// 익명 기출과 준비한 양 나누기: 질문 문장과 숫자만 받는다
app.use('/api/peer', express.json({ limit: '16kb' }));
// 양식 사진을 함께 받는다
app.use('/api/form-split', express.json({ limit: '9mb' }));
// 내 화면으로 포트폴리오 면접: 화면 그림 4장까지
app.use('/api/screens', express.json({ limit: '9mb' }));
app.use(express.json({ limit: '2mb' }));

// 모바일 앱(capacitor://localhost 등)처럼 다른 주소에서 부를 때 허용할 주소. 쉼표로 여러 개
const CORS = (process.env.CC_CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && CORS.includes(origin)) {
    res.set('access-control-allow-origin', origin).set('vary', 'origin').set('access-control-allow-headers', 'content-type, x-cc-device, x-cc-pass').set('access-control-allow-methods', 'GET,POST,PUT,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

const route =
  <T extends z.ZodType>(schema: T, handler: (body: z.infer<T>, provider: AIProvider) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = schema.parse(req.body);
      const id = (body as { provider: ProviderId }).provider;
      // AI는 구독을 고른 뒤에만 쓴다. 고르기 전(demo)이거나, 공개 모드에서 서버 키 AI를 고르면 받지 않는다
      if (id === 'demo') throw new ProviderError(NEED_AI, 403);
      const provider = providers[id];
      // 테스트용: 공개 서버의 ChatGPT 구독은 커리어센터 구독 이용권이 있는 기기만 쓴다 (사용량은 세지 않는다)
      if (provider.id === 'chatgpt-subscription' && isPublic()) {
        const pass = await verifyPass(req.get('x-cc-pass'));
        const plan = pass ? await planState(pass) : null;
        if (!plan || plan.limitTokens === 0) throw new ProviderError('이 서버에서 ChatGPT를 쓰려면 커리어센터 구독이 필요해요. 나 화면의 구독에서 시작해 주세요.', 403, 'need-plan');
      }
      if (provider.id !== 'anthropic-api') return res.json(await handler(body, provider));
      // 커리어센터 AI는 커리어센터 구독의 주간 한도 안에서만 쓴다
      const pass = await verifyPass(req.get('x-cc-pass'));
      const verdict = pass ? await admit(pass, CONTINUES[req.path]?.(body as Record<string, unknown>) ?? false) : 'need-plan';
      if (!pass || verdict === 'need-plan') throw new ProviderError('커리어센터 AI는 구독하면 쓸 수 있어요. 나 화면의 구독에서 시작해 주세요.', 403, 'need-plan');
      if (verdict === 'tired') throw new ProviderError(TIRED, 402, 'tired');
      res.json(await metered(() => handler(body, provider), (micros) => chargeUsage(pass, micros)));
    } catch (err) {
      next(err);
    }
  };

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/providers', async (_req, res) => {
  const list = await Promise.all(Object.values(providers).map((p) => p.status()));
  res.json(list);
});

// ───────── 커리어센터 구독 (주간 사용량, 한도 리셋권) ─────────
app.use('/api/plan', rateLimit('plan', LIMITS.push));
const passOf = async (req: Request) => {
  const id = await verifyPass(req.get('x-cc-pass'));
  if (!id) throw new ProviderError('이용권을 다시 받아 주세요.', 401);
  return id;
};
app.post('/api/plan/pass', async (_req, res, next) => {
  try {
    res.json({ pass: await issuePass() });
  } catch (err) {
    next(err);
  }
});
app.get('/api/plan', async (req, res, next) => {
  try {
    res.json({ ...(await planState(await passOf(req))), products: products(), purchaseOpen: testPurchaseOpen(isPublic()) });
  } catch (err) {
    next(err);
  }
});
// 결제 확인. 인앱결제를 붙이기 전이라 테스트 결제만 받는다 (공개 서버에서는 CC_TEST_PURCHASE=1일 때만)
app.post('/api/plan/buy', async (req, res, next) => {
  try {
    const id = await passOf(req);
    const b = z.object({ product: z.enum(PRODUCT_IDS), store: z.enum(['test']), receipt: z.string().regex(/^test-[A-Za-z0-9-]{8,64}$/) }).parse(req.body);
    if (!testPurchaseOpen(isPublic())) throw new ProviderError('결제는 곧 열려요. 조금만 기다려 주세요.', 501);
    const state = await grant(id, b.product, `${b.store}:${b.receipt}`);
    if (state === 'no-plan') throw new ProviderError('리셋권은 구독 중에 살 수 있어요.', 409);
    res.json(state);
  } catch (err) {
    next(err);
  }
});
// 구독 해지(다음 결제 끄기)와 다시 켜기. 해지해도 만료일까지는 그대로 쓴다
for (const [path, cancel] of [['/api/plan/cancel', true], ['/api/plan/resume', false]] as const) {
  app.post(path, async (req, res, next) => {
    try {
      const state = await setCanceled(await passOf(req), cancel);
      if (state === 'no-plan') throw new ProviderError(cancel ? '지금 쓰고 있는 구독이 없어요.' : '구독 기간이 끝났어요. 플랜을 새로 시작해 주세요.', 409);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });
}
app.post('/api/plan/reset', async (req, res, next) => {
  try {
    const state = await useTicket(await passOf(req));
    if (state === 'no-ticket') throw new ProviderError('리셋권이 없어요. 리셋권을 먼저 사 주세요.', 409);
    if (state === 'no-plan') throw new ProviderError('리셋권은 구독 중에 쓸 수 있어요.', 409);
    res.json(state);
  } catch (err) {
    next(err);
  }
});

// ───────── 경로별 속도 제한 (공개 모드에서만, CC_RATE_LIMIT로 바꿀 수 있음) ─────────
app.use('/api/research', rateLimit('research', LIMITS.research));
for (const path of ['/api/research', '/api/questions', '/api/evaluate', '/api/follow-up', '/api/summary', '/api/discovery', '/api/roadmap', '/api/quest-card', '/api/reverse-questions', '/api/answer-version', '/api/doc-followups', '/api/debate', '/api/retro', '/api/doc-review', '/api/form-split', '/api/form-rewrite', '/api/tailor', '/api/probe-map', '/api/company-fit', '/api/letter-import', '/api/tough-questions', '/api/gap-answer', '/api/pt', '/api/roleplay'])
  app.use(path, rateLimit('ai', LIMITS.ai));
app.use('/api/voice/tts', rateLimit('tts', LIMITS.tts));
app.use('/api/voice/stt', rateLimit('stt', LIMITS.stt));
app.use('/api/speech/morphs', rateLimit('morph', LIMITS.ai));
app.get('/api/sync/:id', rateLimit('syncRead', LIMITS.syncRead));
app.put('/api/sync/:id', rateLimit('syncWrite', LIMITS.syncWrite));
app.use('/api/push', rateLimit('push', LIMITS.push));
app.use('/api/company', rateLimit('company', LIMITS.company));
app.use('/api/company/report', rateLimit('ai', LIMITS.ai));

// 프롬프트에 들어가는 질문, 말하기 지표, 답변 기록. 필요한 필드만 길이를 정해 받는다
const num = (max = 1e6) => z.number().finite().min(-max).max(max).default(0);
const QuestionInput = z.object({
  id: z.string().max(80),
  text: z.string().min(1).max(1000),
  category: QuestionCategory.catch('experience'),
  intent: z.string().max(1000).default(''),
  traitsProbed: z.array(z.string().max(200)).max(20).default([]),
  timeLimitSec: z.number().finite().min(0).max(1200).default(90),
  fromPastQuestion: z.boolean().default(false),
  basis: z.string().max(1000).nullable().default(null),
  askedBy: z.string().max(200).nullable().default(null),
});
const MetricsInput = z.object({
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
  prosody: z.object({ pitchSpreadSt: num(), monotone: z.boolean(), phrases: num(), trailedPhrases: num(), trailOff: z.boolean() }).optional(),
  language: z
    .object({ sentences: num(), longSentences: num(), conjunctions: z.array(z.object({ word: z.string().max(40), count: num() })).max(40).default([]), conjunctionTotal: num(), hedgeCount: num() })
    .optional(),
  lang: z.literal('en').optional(),
  wordsPerMin: num().optional(),
  deliveryScore: num(),
  notes: z.array(z.string().max(500)).max(20).default([]),
});
// 말로 한 답의 받아쓰기 조각 시간과 끊김. 외운 듯 빨라진 구간을 잴 때만 쓴다
const SegmentsInput = z.array(z.object({ text: z.string().max(2000), startMs: num(1e8), endMs: num(1e8) })).max(600).optional().catch(undefined);
const PausesInput = z.array(z.object({ startMs: num(1e8), durationMs: num(1e8) })).max(600).optional().catch(undefined);
const AnswerInput = z.object({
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

app.post(
  '/api/research',
  // company: 공고 화면에서 사용자가 고른 회사(pick)와 근무 지역. 확인된 회사 정보(업종, 규모, 하는 일)를 조사에 넣는다
  route(z.object({ provider: ProviderIdSchema, target: Target, profileDigest: z.string().max(60000).default(''), company: z.object({ pick: z.string().max(60).optional(), location: z.string().max(200).optional() }).default({}) }), async (b, p) => {
    const [status, facts] = await Promise.all([p.status(), researchFacts(b.target.company, b.company)]);
    const insight = await p.run({
      kind: 'research',
      system: SYSTEM_COACH,
      prompt: researchPrompt(b.target, b.profileDigest, status.webResearch, facts?.text ?? ''),
      schema: CompanyInsight,
      web: status.webResearch,
      input: b,
    });
    const clean = cleanInsight(insight, { web: status.webResearch });
    return { ...clean, businessFacts: withPerformance(clean.businessFacts, facts), sources: withFactSources(clean.sources, facts) };
  }),
);

app.post(
  '/api/questions',
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, profileDigest: z.string().max(60000).default(''), weaknesses: z.array(z.string().max(200)).max(10).default([]), gaps: z.array(z.string().max(300)).max(15).default([]) }), async (b, p) => {
    const en = b.target.language === 'en';
    const out = await p.run({
      kind: 'questions',
      system: systemFor(b.target),
      // 영어로 답하기는 자기소개(와 지원 동기)만 짧게
      prompt: en ? englishQuestionsPrompt(b.target, b.insight, b.profileDigest, Math.min(2, b.target.questionCount)) : questionsPrompt(b.target, b.insight, b.profileDigest, b.target.questionCount, b.weaknesses, b.gaps),
      schema: QuestionSet,
      input: b,
    });
    // id는 서버에서 다시 매겨 중복을 막는다
    // 임원면접은 질문마다 기댄 회사 사실을 한 줄로 붙인다
    const cleaned = cleanQuestions(out.questions, b.insight);
    const questions = (b.target.format === 'exec' ? factBasis(cleaned, out.questions, b.insight.businessFacts) : cleaned).map((q, i) => ({ ...q, id: `q${i + 1}`, timeLimitSec: Math.min(240, Math.max(30, q.timeLimitSec || 90)) }));
    // 너무 길거나 두 가지를 묻거나 딱딱한 질문만 한 번 더 다시 쓴다
    const rewrite = (prompt: string) => p.run({ kind: 'questions', system: SYSTEM_COACH, prompt, schema: QuestionRewrite, input: b });
    // 말투 다시 쓰기는 한국어 질문 규칙이라 영어 질문에는 쓰지 않는다
    if (en) return { questions: questions.slice(0, Math.min(2, b.target.questionCount)).map((q) => ({ ...q, basis: null, fromPastQuestion: false })) };
    return { questions: await fixQuestionTalk(questions, rewrite, { company: b.target.company, role: b.target.role, format: b.target.format }) };
  }),
);

app.post(
  '/api/evaluate',
  route(
    z.object({
      provider: ProviderIdSchema,
      target: Target,
      insight: CompanyInsight,
      question: QuestionInput,
      transcript: z.string().max(20000),
      metrics: MetricsInput,
      profileDigest: z.string().max(60000).default(''),
      tone: z.enum(['cheer', 'plain', 'direct']).optional(),
      typed: z.boolean().optional(),
      upcoming: z.array(z.string().max(500)).max(30).default([]),
      // 꼬리질문 답이면 앞 질문과 답, 면접관이 집은 말
      followUpOf: z
        .object({ question: z.string().max(1000), transcript: z.string().max(20000), quote: z.string().max(200).nullable().default(null), probe: FollowUpProbe.nullable().catch(null).default(null) })
        .optional(),
      segments: SegmentsInput,
      pauses: PausesInput,
      // 이 면접의 앞 답들. 여러 답에 똑같이 되풀이된 말을 찾는다
      earlier: z.array(z.object({ transcript: z.string().max(20000), typed: z.boolean().optional() })).max(30).optional(),
    }),
    async (b, p) => {
      const fb = cleanFeedback(
        await p.run({
          kind: 'evaluate',
          system: systemFor(b.target),
          prompt: b.target.language === 'en' ? englishEvaluatePrompt(b) : evaluatePrompt(b),
          schema: AnswerFeedback,
          input: b,
        }),
        b.transcript,
        // 권장 시간을 넘긴 말 답에서만 자를 곳을 남긴다
        { over: needsCut(b) },
      );
      // 1분 답 연습은 고칠 점을 하나만
      return b.target.storyContext ? oneFix(fb) : fb;
    },
  ),
);

// 답변 직후 꼬리질문만 빠르게 (평가 전체는 따로 뒤에서)
app.post(
  '/api/follow-up',
  route(
    z.object({
      provider: ProviderIdSchema,
      target: Target,
      question: QuestionInput,
      transcript: z.string().max(20000),
      upcoming: z.array(z.string().max(500)).max(30).default([]),
      // 이 면접에서 이미 꼬리질문으로 파고든 말. 같은 말을 두 번 집지 않게
      asked: z.array(z.string().max(200)).max(30).default([]),
      // 영어 연습의 두 번째 꼬리질문이면 앞 꼬리질문의 종류. 같은 종류를 다시 묻지 않게
      prevProbe: FollowUpProbe.nullable().optional(),
    }),
    async (b, p) => {
      const en = b.target.language === 'en';
      const out = cleanFollowUp(
        await p.run({
          kind: 'followUp',
          system: systemFor(b.target),
          prompt: en ? englishFollowUpPrompt(b) : followUpPrompt(b),
          schema: FollowUp,
          fast: true,
          input: b,
        }),
        b.transcript,
        b.asked,
        en ? 'en' : 'ko',
      );
      // 두 번째 꼬리질문이 앞과 같은 종류로 오면 다른 종류의 기본 질문으로 바꾼다
      const swap = en && out.followUpQuestion ? probeToReplace(b.prevProbe, out.probe) : null;
      return swap ? { ...out, probe: swap, followUpQuestion: englishProbeQuestion(swap, out.quote) } : out;
    },
  ),
);

// PT 면접: 발표 주제와 상황 자료 한 묶음
app.post(
  '/api/pt/topic',
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, seed: z.string().max(1000).optional(), prepMin: z.number().int().min(1).max(60).optional() }), async (b, p) => {
    const d = ptDefaults(b.target.company);
    const t = await p.run({ kind: 'ptTopic', system: SYSTEM_COACH, prompt: ptTopicPrompt({ ...b, prepMin: b.prepMin ?? d.prepMin, presentMin: d.presentMin }), schema: PtTopic, input: b });
    return { title: t.title.trim(), situation: t.situation.trim(), materials: t.materials.map((m) => m.replace(/^\s*[(\[]?가상의?\s*자료[)\]]?\s*[:：]?\s*/, '').trim()).filter(Boolean).slice(0, 5), ask: t.ask.trim() };
  }),
);

// PT 면접: 발표 전사를 보고 질의응답 질문 (꼬리질문과 따로)
const PtTopicInput = z.object({ title: z.string().min(1).max(500), situation: z.string().max(2000).default(''), materials: z.array(z.string().max(500)).max(8).default([]), ask: z.string().max(500).default('') });
app.post(
  '/api/pt/qna',
  route(z.object({ provider: ProviderIdSchema, target: Target, topic: PtTopicInput, transcript: z.string().max(20000), count: z.number().int().min(1).max(6).default(4) }), async (b, p) => {
    const out = await p.run({ kind: 'ptQna', system: SYSTEM_COACH, prompt: ptQnaPrompt(b), schema: PtQna, fast: true, input: b });
    return { questions: out.questions.map((q) => q.trim()).filter(Boolean).slice(0, b.count) };
  }),
);

app.post(
  '/api/summary',
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, answers: z.array(AnswerInput).max(30), tone: z.enum(['cheer', 'plain', 'direct']).optional() }), async (b, p) => {
    // 영어 면접은 설명은 한국어, 인용과 바꾼 문장은 영어로
    const enNote = b.target.language === 'en' ? ENGLISH_SUMMARY_NOTE : '';
    const ask = (extra = '') => p.run({ kind: 'summary', system: systemFor(b.target), prompt: summaryPrompt(b.target, b.insight, b.answers, b.tone) + enNote + extra, schema: SessionSummary, input: b });
    const first = cleanSummary(await ask(), b.answers);
    // 맨 위 고칠 점이 어느 지원자에게나 할 말이면 한 번만 더 묻는다
    if (!first.topFix || !isGenericFix(first.topFix.problem) || b.answers.length < 2) return first;
    const again = cleanSummary(await ask(sharpenTopFixNote(first.topFix.problem)), b.answers);
    return again.topFix && !isGenericFix(again.topFix.problem) ? again : first;
  }),
);

app.post(
  '/api/discovery',
  route(
    z.object({
      provider: ProviderIdSchema,
      messages: z.array(z.object({ role: z.enum(['coach', 'user']), text: z.string().max(4000) })).max(60),
      profileDigest: z.string().max(60000).default(''),
      existingTitles: z.array(z.string().max(200)).max(100).default([]),
      goalHint: z.string().max(400).default(''),
      sources: z.string().max(40000).default(''),
      cards: z
        .array(
          z.object({
            id: z.string().max(80),
            title: z.string().max(200),
            org: z.string().max(200).default(''),
            period: z.string().max(100).default(''),
            situation: z.string().max(2000).default(''),
            action: z.string().max(2000).default(''),
            result: z.string().max(2000).default(''),
            role: z.string().max(200).default(''),
            thisChat: z.boolean().default(false),
          }),
        )
        .max(60)
        .default([]),
    }),
    async (b, p) => cleanDiscoveryTurn(await p.run({ kind: 'discovery', system: SYSTEM_COACH, prompt: discoveryPrompt(b), schema: DiscoveryTurn, input: b }), b),
  ),
);

app.post(
  '/api/roadmap',
  route(
    z.object({
      provider: ProviderIdSchema,
      goal: z.object({ company: z.string().max(200), role: z.string().max(200), postingText: z.string().max(40000) }),
      insight: CompanyInsight,
      cards: z.array(z.object({ title: z.string().max(200), summary: z.string().max(2000) })).max(100),
      weaknesses: z.array(z.string().max(200)).max(10).default([]),
    }),
    async (b, p) => cleanRoadmap(await p.run({ kind: 'roadmap', system: SYSTEM_COACH, prompt: roadmapPrompt(b), schema: RoadmapPlan, input: b }), b.goal.postingText),
  ),
);

app.post(
  '/api/quest-card',
  route(
    z.object({
      provider: ProviderIdSchema,
      questTitle: z.string().max(300),
      questWhy: z.string().max(1000),
      target: z.string().max(300),
      result: z.string().min(1).max(6000),
      company: z.string().max(200),
      role: z.string().max(200),
    }),
    (b, p) => p.run({ kind: 'questCard', system: SYSTEM_COACH, prompt: questCardPrompt(b), schema: CardDraft, input: b }),
  ),
);

app.post(
  '/api/reverse-questions',
  route(
    z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), insight: CompanyInsight, postingText: z.string().max(40000).default('') }),
    (b, p) => p.run({ kind: 'reverse', system: SYSTEM_COACH, prompt: reverseQuestionsPrompt(b), schema: ReverseQuestions, input: b }),
  ),
);

app.post(
  '/api/answer-version',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200),
      role: z.string().max(200),
      kind: z.string().max(40),
      seconds: z.number().int().min(10).max(300),
      question: z.string().max(300),
      insight: CompanyInsight,
      profileDigest: z.string().max(60000).default(''),
      styleSample: z.string().max(6000).default(''),
    }),
    (b, p) => p.run({ kind: 'answerVersion', system: SYSTEM_COACH, prompt: answerVersionPrompt(b), schema: AnswerVersion, input: b }),
  ),
);

// 영어 자기소개 초안: 한국어 자기소개 버전과 경험 카드로. 바탕 글에 없는 숫자는 unsure로 돌려줘 사용자가 확인하게 한다 (저장은 화면에서 사용자가)
app.post(
  '/api/answer-version/en',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200),
      role: z.string().max(200),
      seconds: z.number().int().min(15).max(120),
      question: z.string().max(300),
      koreanVersion: z.string().max(6000).default(''),
      profileDigest: z.string().max(60000).default(''),
    }),
    async (b, p) =>
      checkEnglishIntro(
        await p.run({ kind: 'answerVersion', system: SYSTEM_COACH + ENGLISH_SYSTEM_NOTE, prompt: englishIntroPrompt(b), schema: AnswerVersion, input: b }),
        `${b.koreanVersion}\n${b.profileDigest}`,
        b.seconds,
      ),
  ),
);

app.post(
  '/api/doc-followups',
  route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), docText: z.string().min(20).max(40000) }), (b, p) =>
    p.run({ kind: 'docFollowUps', system: SYSTEM_COACH, prompt: docFollowUpsPrompt(b), schema: DocFollowUps, input: b }),
  ),
);

// ───────── 양식 맞춤 다시 쓰기 ─────────
const FormImage = z.string().max(4_000_000).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const CharUnitSchema = z.enum(['withSpaces', 'withoutSpaces']);

// 붙여 넣은 양식 글이나 양식 사진에서 문항과 글자 수를 나눈다
app.post(
  '/api/form-split',
  route(
    z
      .object({ provider: ProviderIdSchema, text: z.string().max(30000).default(''), images: z.array(FormImage).max(4).default([]) })
      .refine((b) => b.text.trim().length >= 5 || b.images.length > 0, '양식 글이나 사진을 넣어 주세요.'),
    async (b, p) => {
      const decoded = b.images.map((u) => {
        const [, mediaType, data] = u.match(/^data:(image\/\w+);base64,(.*)$/)!;
        return { data: Buffer.from(data, 'base64'), mediaType };
      });
      const images = (await Promise.all(decoded.map(sliceTall))).flat().slice(0, 10);
      const r = await p.run({ kind: 'formSplit', system: SYSTEM_COACH, prompt: formSplitPrompt({ text: b.text, hasImages: images.length > 0 }), schema: FormQuestions, images: images.length ? images : undefined, input: { text: b.text } });
      return cleanFormQuestions(r);
    },
  ),
);

// 내 이력서, 자소서, 경험 카드로 양식 문항마다 답을 쓴다. 자료에 없는 숫자나 성과는 후처리로 거른다
app.post(
  '/api/form-rewrite',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      traits: z.string().max(4000).default(''),
      profileDigest: z.string().max(60000).default(''),
      pastWriting: z.string().max(40000).default(''),
      extraFacts: z.string().max(6000).default(''),
      questions: z
        .array(z.object({ question: z.string().min(2).max(1000), limit: z.number().int().min(0).max(5000).default(0), unit: CharUnitSchema.default('withSpaces'), min: z.number().int().min(0).max(5000).default(0), limitText: z.string().max(80).default('') }))
        .min(1)
        .max(10),
    }),
    async (b, p) => {
      const draft = await p.run({ kind: 'formRewrite', system: SYSTEM_COACH, prompt: formRewritePrompt(b), schema: FormRewriteDraft, input: b });
      // 공고에 적힌 숫자(경력 3년 이상 등)는 지원자의 사실이 아니라서 넣지 않는다
      const source = [b.profileDigest, b.pastWriting, b.extraFacts, ...b.questions.map((q) => q.question)].join('\n');
      return cleanFormRewrite(draft, b.questions, source);
    },
  ),
);

// 내가 쓴 자소서를 공고와 인재상에 맞춰 고칠 곳을 고른다. 새로 써 주지 않는다 (프롬프트와 다듬기는 tailor.ts)
app.post(
  '/api/tailor',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      traits: z.string().max(4000).default(''),
      question: z.string().max(1000).default(''),
      limit: z.number().int().min(0).max(5000).default(0),
      unit: CharUnitSchema.default('withSpaces'),
      text: z.string().min(20, '고칠 글을 조금 더 넣어 주세요.').max(8000),
      cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
    }),
    async (b, p) => cleanTailor(await p.run({ kind: 'tailor', system: SYSTEM_COACH, prompt: tailorPrompt(b), schema: TailorReview, input: b }), b),
  ),
);

// 면접관이 찌를 곳 지도: 자소서 문장마다 면접관이 파고들 곳과 꼬리질문. 고친 문장은 쓰지 않는다 (프롬프트와 다듬기는 probeMap.ts)
app.post(
  '/api/probe-map',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      requirements: z.array(z.string().max(300)).max(20).default([]),
      question: z.string().max(1000).default(''),
      text: z.string().min(20, '자소서를 조금 더 넣어 주세요.').max(8000),
      otherLetters: z.array(z.string().max(8000)).max(8).default([]),
      cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
      resume: z.string().max(12000).default(''),
      rules: z.array(z.object({ quote: z.string().max(1000), kind: z.enum(PROBE_KINDS) })).max(40).default([]),
    }),
    async (b, p) => cleanProbeMap(await p.run({ kind: 'probeMap', system: SYSTEM_COACH, prompt: probeMapPrompt(b), schema: ProbeMapAi, input: b }), b),
  ),
);

// 이 회사에 맞추기: 회사 세 줄, 가장 맞는 내 이야기 하나, 첫 문단에 꺼낼 이야기 한 줄. 문단은 지원자가 직접 쓴다 (프롬프트와 다듬기는 companyFit.ts)
app.post(
  '/api/company-fit',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      research: z.string().min(10, '회사 알아보기를 먼저 해 주세요.').max(8000),
      cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(40).default([]),
      portfolio: z.string().max(10000).default(''),
    }),
    async (b, p) => cleanCompanyFit(await p.run({ kind: 'companyFit', system: SYSTEM_FIT, prompt: companyFitPrompt(b), schema: CompanyFit, input: b }), b),
  ),
);

// 예전에 낸 자소서를 한꺼번에 받아 회사, 문항별 답으로 나누고 경험 카드 초안을 뽑는다 (프롬프트와 다듬기는 letterImport.ts)
app.post(
  '/api/letter-import',
  route(
    z.object({
      provider: ProviderIdSchema,
      text: z.string().min(50, '자소서를 조금 더 넣어 주세요.').max(MAX_IMPORT_CHARS, '한 번에 6만 자까지 넣을 수 있어요. 나눠서 넣어 주세요.'),
      cards: z.array(z.object({ title: z.string().min(1).max(200), detail: z.string().max(2000) })).max(60).default([]),
    }),
    async (b, p) => cleanLetterImport(await p.run({ kind: 'letterImport', system: SYSTEM_COACH, prompt: letterImportPrompt(b), schema: LetterImport, input: b }), b),
  ),
);

// 내 이력에서 나올 곤란한 질문(공백기, 계약 만료, 짧은 근무 등)을 고른다. 새로 시작하는 요청이라 CONTINUES에 넣지 않는다 (프롬프트와 다듬기는 tough.ts)
app.post(
  '/api/tough-questions',
  route(
    z.object({
      provider: ProviderIdSchema,
      digest: z.string().min(20, '경험 카드나 이력서를 조금 더 채워 주세요.').max(20000),
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      /** 기기 날짜. 마지막 일이 끝난 뒤 공백을 셀 때 쓴다 */
      today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    async (b, p) => {
      const args = { ...b, today: b.today ?? localDay() };
      return cleanTough(await p.run({ kind: 'toughQuestions', system: SYSTEM_TOUGH, prompt: toughPrompt(args), schema: ToughQuestions, input: b }), b);
    },
  ),
);

// 공백기 첫 질문 30초 답과 이어지는 되물음. 지원자가 말한 상황으로만 초안을 쓴다 (프롬프트와 다듬기는 gapAnswer.ts, 공백 찾기와 길이 재기는 core gapAnswer.ts)
app.post(
  '/api/gap-answer',
  route(
    z
      .object({
        provider: ProviderIdSchema,
        digest: z.string().max(20000).default(''),
        gapLine: z.string().max(400).default(''),
        question: z.string().max(300).default(''),
        did: z.string().max(1000).default(''),
        prepared: z.string().max(1000).default(''),
        ready: z.string().max(500).default(''),
        company: z.string().max(200).default(''),
        role: z.string().max(200).default(''),
        postingText: z.string().max(40000).default(''),
      })
      .refine((b) => b.did.trim().length >= 2 || b.prepared.trim().length >= 2, '공백 동안 한 일이나 지금 준비한 것을 짧게라도 적어 주세요.'),
    async (b, p) => cleanGapAnswer(await p.run({ kind: 'gapAnswer', system: SYSTEM_GAP, prompt: gapPrompt(b), schema: GapAnswer, input: b }), b),
  ),
);

// ───────── 성과 숫자 털기 (프롬프트와 다듬기는 numberDrill.ts, 줄 고르기와 확인할 숫자는 core numberDrill.ts) ─────────
// ───────── 연봉 이야기 연습 (프롬프트와 다듬기는 salaryTalk.ts) ─────────
app.use('/api/salary', rateLimit('ai', LIMITS.ai));
const SalaryBody = {
  provider: ProviderIdSchema,
  company: z.string().max(200).default(''),
  role: z.string().max(200).default(''),
  asker: SalaryAsker.catch('ceo'),
  scene: SalaryScene.catch('ask'),
  current: z.string().max(80).default(''),
  offer: z.string().max(80).default(''),
  history: z.array(z.object({ speaker: z.enum(['interviewer', 'me']), text: z.string().max(3000) })).max(8).default([]),
};
app.post(
  '/api/salary/turn',
  route(z.object(SalaryBody), async (b, p) => {
    const last = b.history.filter((h) => h.speaker === 'me').length >= SALARY_MAX_TURNS;
    return cleanSalaryLine(await p.run({ kind: 'salaryTurn', system: SYSTEM_SALARY_INTERVIEWER, prompt: salaryTurnPrompt(b, last), schema: SalaryInterviewerLine, fast: true, input: b }), b, last);
  }),
);
app.post(
  '/api/salary/review',
  route(z.object({ ...SalaryBody, history: SalaryBody.history.refine((h) => h.some((x) => x.speaker === 'me'), '내 답이 없어요') }), async (b, p) =>
    cleanSalaryReview(await p.run({ kind: 'salaryReview', system: SYSTEM_SALARY_REVIEW, prompt: salaryReviewPrompt(b), schema: SalaryReview, input: b }), b),
  ),
);

app.use('/api/number-drill', rateLimit('ai', LIMITS.ai));
const NumberDrillBody = {
  provider: ProviderIdSchema,
  line: z.string().min(2).max(400),
  context: z.string().max(300).default(''),
  company: z.string().max(200).default(''),
  role: z.string().max(200).default(''),
  turns: z
    .array(z.object({ angle: NumberAngle.catch('myPart'), need: z.string().max(80).default(''), question: z.string().max(400), answer: z.string().max(2000).default(''), unknown: z.boolean().default(false) }))
    .max(6)
    .default([]),
};
app.post(
  '/api/number-drill/next',
  route(z.object(NumberDrillBody), async (b, p) => cleanNumberNext(await p.run({ kind: 'numberNext', system: SYSTEM_NUMBERS, prompt: numberNextPrompt(b), schema: NumberDrillNext, fast: true, input: b }), b)),
);
app.post(
  '/api/number-drill/wrap',
  route(z.object(NumberDrillBody), async (b, p) => cleanNumberWrap(await p.run({ kind: 'numberWrap', system: SYSTEM_NUMBERS, prompt: numberWrapPrompt(b), schema: NumberDrillWrap, fast: true, input: b }), b)),
);

// ───────── 내 코드로 기술면접 (프롬프트와 다듬기는 codeAsk.ts, 주소 읽기와 파일 고르기는 core codeAsk.ts) ─────────
// 저장소는 앱이 GitHub에서 직접 받고, 서버는 지원자가 고른 파일만 받는다
app.use('/api/code', rateLimit('ai', LIMITS.ai));
app.post(
  '/api/code/questions',
  route(
    z
      .object({
        provider: ProviderIdSchema,
        repo: z.string().min(3).max(200),
        role: z.string().max(200).default(''),
        company: z.string().max(200).default(''),
        unity: z.boolean().default(false),
        files: z
          .array(z.object({ path: z.string().min(1).max(400), text: z.string().min(1).max(CODE_FILE_MAX + 200), mine: z.boolean().default(true), note: z.string().max(200).default('') }))
          .min(1, '파일을 하나 이상 골라 주세요.')
          .max(CODE_PICK_MAX, `파일은 ${CODE_PICK_MAX}개까지 고를 수 있어요.`),
      })
      .refine((b) => b.files.reduce((n, f) => n + f.text.length, 0) <= CODE_TOTAL_MAX + 1000, '고른 코드가 너무 길어요. 파일을 줄여 주세요.'),
    async (b, p) => cleanCodeQuestionsOut(await p.run({ kind: 'codeQuestions', system: SYSTEM_CODE, prompt: codeQuestionsPrompt(b), schema: CodeQuestions, input: b }), b.files),
  ),
);
// 구조를 글로 적고 묻기: "BattleManager -> EnemySpawner, UIManager" 같은 줄에서 화살표 하나를 집어 묻는다 (core structureAsk.ts)
app.post(
  '/api/code/structure',
  route(
    z
      .object({
        provider: ProviderIdSchema,
        structure: z.string().min(3).max(STRUCTURE_MAX_CHARS + 500),
        role: z.string().max(200).default(''),
        project: z.string().max(100).default(''),
      })
      .refine((b) => parseStructure(b.structure).length > 0, '"BattleManager -> UIManager"처럼 화살표로 한 줄 이상 적어 주세요.'),
    async (b, p) => {
      const edges = parseStructure(b.structure);
      const prompt = structureQuestionsPrompt({ structure: structureContext(edges), role: b.role, project: b.project });
      return cleanStructureQuestionsOut(await p.run({ kind: 'structureQuestions', system: SYSTEM_CODE, prompt, schema: StructureQuestions, input: b }), edges);
    },
  ),
);

// ───────── 내 화면으로 포트폴리오 면접 (프롬프트와 다듬기는 screenAsk.ts, 순서와 답하지 못한 곳은 core screenAsk.ts) ─────────
// 화면 그림은 질문을 만드는 데만 쓰고 남기지 않는다
app.use('/api/screens', rateLimit('ai', LIMITS.ai));
app.post(
  '/api/screens/questions',
  route(
    z.object({
      provider: ProviderIdSchema,
      role: z.string().max(200).default(''),
      company: z.string().max(200).default(''),
      project: z.string().max(300).default(''),
      images: z.array(FormImage).min(1, '화면을 하나 이상 올려 주세요.').max(SCREEN_MAX, `화면은 ${SCREEN_MAX}장까지 올릴 수 있어요.`),
      captions: z.array(z.string().max(200)).max(SCREEN_MAX).default([]),
    }),
    async (b, p) => {
      const images = b.images.map((u) => {
        const [, mediaType, data] = u.match(/^data:(image\/\w+);base64,(.*)$/)!;
        return { data: Buffer.from(data, 'base64'), mediaType };
      });
      const captions = b.images.map((_, i) => b.captions[i] ?? '');
      const out = await p.run({ kind: 'screenQuestions', system: SYSTEM_SCREEN, prompt: screenQuestionsPrompt({ role: b.role, company: b.company, project: b.project, captions }), schema: ScreenQuestions, images, input: { role: b.role, captions } });
      return cleanScreenQuestionsOut(out, images.length);
    },
  ),
);

// ───────── 경험을 질문으로 끌어내 1분짜리 말로 (프롬프트와 다듬기는 storyDig.ts, 순서와 남은 개수는 core storyDig.ts) ─────────
app.use('/api/story', rateLimit('ai', LIMITS.ai));
const StoryBody = {
  provider: ProviderIdSchema,
  goal: StoryGoal.catch('hardship'),
  role: z.string().max(200).default(''),
  turns: z
    .array(z.object({ question: z.string().max(400), answer: z.string().max(2000).default('') }))
    .min(1)
    .max(STORY_MAX_TURNS),
};
app.post(
  '/api/story/next',
  route(z.object(StoryBody), async (b, p) => cleanStoryNext(await p.run({ kind: 'storyNext', system: SYSTEM_STORY, prompt: storyNextPrompt(b), schema: StoryNext, fast: true, input: b }), b)),
);
app.post(
  '/api/story/draft',
  route(z.object(StoryBody), async (b, p) => cleanStoryDraft(await p.run({ kind: 'storyDraft', system: SYSTEM_STORY, prompt: storyDraftPrompt(b), schema: StoryDraft, input: b }), b)),
);

// ───────── 조별 인성면접 (프롬프트와 다듬기는 groupInterview.ts, 순서와 견주기는 core groupInterview.ts) ─────────
app.use('/api/group', rateLimit('ai', LIMITS.ai));
app.post(
  '/api/group/setup',
  route(z.object({ provider: ProviderIdSchema, role: z.string().max(200).default(''), company: z.string().max(200).default('') }), async (b, p) =>
    cleanGroupSetupOut(await p.run({ kind: 'groupSetup', system: SYSTEM_GROUP, prompt: groupSetupPrompt(b), schema: GroupSetup, input: b })),
  ),
);
app.post(
  '/api/group/review',
  route(
    z.object({
      provider: ProviderIdSchema,
      role: z.string().max(200).default(''),
      questions: z.array(z.object({ text: z.string().max(400) })).min(1).max(6),
      lines: z.array(z.object({ speaker: z.string().max(40), text: z.string().max(3000), question: z.number().int().min(0).max(6), sec: z.number().finite().min(0).max(600).default(0), typed: z.boolean().optional() })).max(60),
      compare: z.string().max(400).default(''),
    }),
    async (b, p) => cleanGroupReview(await p.run({ kind: 'groupReview', system: SYSTEM_GROUP, prompt: groupReviewPrompt(b), schema: GroupReview, input: b }), b),
  ),
);

// ───────── 면접 본 날 말로 털어놓는 복기 (프롬프트와 다듬기는 debriefTalk.ts, 합치기와 되풀이 세기는 core debriefTalk.ts) ─────────
app.use('/api/debrief', rateLimit('ai', LIMITS.ai));
app.post(
  '/api/debrief/review',
  route(
    z.object({
      provider: ProviderIdSchema,
      company: z.string().min(1).max(200),
      role: z.string().max(200).default(''),
      round: z.string().max(40).default(''),
      format: z.string().max(40).default(''),
      postingText: z.string().max(40000).default(''),
      traits: z.array(z.string().max(100)).max(12).default([]),
      told: z.string().min(20, '기억나는 질문과 답을 조금 더 말해 주세요.').max(20000),
    }),
    async (b, p) => cleanDebriefReviewOut(await p.run({ kind: 'debriefReview', system: SYSTEM_DEBRIEF, prompt: debriefReviewPrompt(b), schema: DebriefReview, input: b }), b.told),
  ),
);

// ───────── 지원 돌아보기 (프롬프트와 다듬기는 retro.ts) ─────────
// ChatGPT 구독은 테스트 전용이라 리포트 생성에는 쓰지 않는다
const RetroProvider = ProviderIdSchema.refine((id) => id !== 'chatgpt-subscription', '돌아보기는 ChatGPT로 만들 수 없어요. 설정에서 다른 AI를 골라 주세요.');
const RetroBase = { provider: RetroProvider, outcome: z.enum(['pass', 'fail']), digest: z.string().min(1).max(20000) };

app.post(
  '/api/retro/questions',
  route(z.object(RetroBase), async (b, p) =>
    cleanRetroQuestions(await p.run({ kind: 'retroQuestions', system: SYSTEM_RETRO, prompt: retroQuestionsPrompt(b), schema: RetroQuestions, input: b })),
  ),
);
app.post(
  '/api/retro/report',
  route(
    z.object({
      ...RetroBase,
      company: z.string().max(200),
      role: z.string().max(200),
      answers: z.array(z.object({ question: z.string().max(300), answer: z.string().max(2000) })).max(6),
      /** 실제 전형에서 있었던 일 (복기 질문과 메모). 지어낸 차이를 걸러 낼 때 쓴다 */
      real: z.array(z.string().max(2000)).max(80).default([]),
    }),
    async (b, p) =>
      cleanRetroReport(
        await p.run({ kind: 'retroReport', system: SYSTEM_RETRO, prompt: retroReportPrompt(b), schema: RetroReport, input: b }),
        [...b.real, ...b.answers.map((a) => a.answer)].join('\n'),
      ),
  ),
);

// 떨어진 서류 돌아보기: 낸 자소서와 공고를 비교해 덜 보인 것과 다음에 바꿀 것 하나 (프롬프트와 다듬기는 docReview.ts)
app.post(
  '/api/doc-review',
  route(
    z.object({
      provider: RetroProvider,
      company: z.string().max(200).default(''),
      role: z.string().max(200).default(''),
      postingText: z.string().max(40000).default(''),
      traits: z.string().max(4000).default(''),
      letters: z
        .array(z.object({ question: z.string().max(1000).default(''), text: z.string().min(20, '낸 자소서를 조금 더 넣어 주세요.').max(8000) }))
        .min(1, '낸 자소서를 넣어 주세요.')
        .max(8),
      noNews: z.boolean().default(false),
    }),
    async (b, p) => cleanDocReview(await p.run({ kind: 'docReview', system: SYSTEM_DOC_REVIEW, prompt: docReviewPrompt(b), schema: DocReview, input: b }), b),
  ),
);

// ───────── 영업 롤플레이 (프롬프트와 다듬기는 roleplay.ts) ─────────
const RoleplayCtx = z
  .object({
    company: z.string().max(200),
    role: z.string().max(200),
    summary: z.string().max(2000).default(''),
    products: z.array(z.string().max(200)).max(12).default([]),
    news: z.array(z.string().max(300)).max(5).default([]),
    posting: z.string().max(4000).default(''),
  })
  .nullable()
  .default(null);
const RoleplaySetupIn = z.object({
  customerRole: z.string().max(100),
  customerName: z.string().max(60),
  place: z.string().max(300),
  product: z.string().max(300),
  fromCompany: z.boolean(),
  brief: z.string().max(600),
  personality: z.string().max(400),
  hiddenNeed: z.string().max(400),
  needQuestions: z.array(z.string().max(300)).max(4),
  objections: z.array(z.string().max(200)).max(5),
  opening: z.string().max(400),
});
const RoleplayHistory = z.array(z.object({ speaker: z.enum(['customer', 'me']), text: z.string().max(3000) })).min(1).max(16);

// 새로 시작하는 요청이라 상황 만들기는 CONTINUES에 넣지 않는다
app.post(
  '/api/roleplay/setup',
  route(z.object({ provider: ProviderIdSchema, context: RoleplayCtx, avoid: z.array(z.string().max(200)).max(6).default([]) }), async (b, p) =>
    cleanRoleplaySetup(await p.run({ kind: 'roleplaySetup', system: SYSTEM_ROLEPLAY_SETUP, prompt: roleplaySetupPrompt(b), schema: RoleplaySetup, input: b }), b.context),
  ),
);
app.post(
  '/api/roleplay/turn',
  route(z.object({ provider: ProviderIdSchema, setup: RoleplaySetupIn, history: RoleplayHistory, last: z.boolean().default(false), revealed: z.boolean().default(false) }), async (b, p) => {
    const myTurns = b.history.filter((h) => h.speaker === 'me').length;
    const args = { ...b, myTurns };
    // 고객 대사는 짧은 지시와 최근 대화만 보내고 대사와 표정만 받는다 (roleplay.ts roleplayTurnTask)
    return runRoleplayTurn(p, args, b);
  }),
);
app.post(
  '/api/roleplay/review',
  route(
    z.object({
      provider: ProviderIdSchema,
      setup: RoleplaySetupIn,
      history: RoleplayHistory,
      revealed: z.boolean().default(false),
      elapsedSec: z.number().min(0).max(3600),
      longTurns: z.number().int().min(0).max(10).default(0),
    }),
    async (b, p) => {
      const stats = { ...roleplayStats(b.history), elapsedSec: Math.round(b.elapsedSec), longTurns: b.longTurns };
      return cleanRoleplayReview(await p.run({ kind: 'roleplayReview', system: SYSTEM_ROLEPLAY_REVIEW, prompt: roleplayReviewPrompt({ ...b, stats }), schema: RoleplayReview, input: b }), b);
    },
  ),
);

// ───────── 토론 면접 ─────────
const Setup = z.object({ topic: z.string().max(400), background: z.string().max(1000), participants: z.array(z.object({ name: z.string().max(40), stance: z.string().max(300), personality: z.string().max(200) })).max(4) });
const History = z.array(z.object({ speaker: z.string().max(40), text: z.string().max(3000) })).max(40);

app.post(
  '/api/debate/setup',
  route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), insight: CompanyInsight }), (b, p) =>
    p.run({ kind: 'debateSetup', system: SYSTEM_COACH, prompt: debateSetupPrompt(b), schema: DebateSetup, input: b }),
  ),
);
app.post(
  '/api/debate/turn',
  // cutIn: 내 말이 길어져 끼어드는 참가자가 말을 자르는 발언, wrapUp: 사회자가 결론을 재촉한 뒤
  route(z.object({ provider: ProviderIdSchema, setup: Setup, history: History, speaker: z.string().max(40), round: z.number().int().min(0).max(10), cutIn: z.boolean().optional(), wrapUp: z.boolean().optional() }), (b, p) =>
    p.run({ kind: 'debateTurn', system: '당신은 토론 면접에 참가한 한국인 취업 준비생입니다. 자연스러운 구어체로 말합니다.', prompt: debateTurnPrompt(b), schema: DebateTurn, input: b }),
  ),
);
app.post(
  '/api/debate/evaluate',
  route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), setup: Setup, history: History }), (b, p) =>
    p.run({ kind: 'debateEvaluate', system: SYSTEM_COACH, prompt: debateEvaluatePrompt(b), schema: DebateFeedback, input: b }),
  ),
);

// ───────── 음성 ─────────
app.get('/api/voice/status', (_req, res) => res.json(voiceStatus()));

/**
 * 서버 음성(읽어주기, 받아쓰기)도 커리어센터 구독의 주간 한도 안에서 쓴다. 돈이 드는 엔진을 부를 때만 확인하고 센다.
 * 음성은 이미 시작한 모의면접과 연습 안에서만 쓰므로 이어 하는 요청으로 본다 (admit의 continuing).
 * 그래서 하던 면접은 몫이 떨어져도 넘겨 주는 양(모의면접 1.5번 값, 음성 값 포함) 안에서 사람 목소리로 끝까지 마친다.
 * 넘겨 주는 양까지 다 쓰면 402, 이용권이 없으면 403을 돌려주고, 화면은 기기 음성과 기기 받아쓰기로 이어 간다.
 * 새 면접은 질문 만들기에서 이미 막히므로, 음성만으로 한도를 넘겨 쓸 수는 없다
 */
function voiceMeter(req: Request) {
  const pass = verifyPass(req.get('x-cc-pass'));
  const gate = async () => {
    const id = await pass;
    const verdict = id ? await admit(id, true) : 'need-plan';
    if (!id || verdict === 'need-plan') throw new ProviderError('사람 같은 목소리는 구독하면 쓸 수 있어요. 기기 기본 목소리로 이어 갈게요.', 403, 'need-plan');
    if (verdict === 'tired') throw new ProviderError(TIRED, 402, 'tired');
  };
  return {
    gate,
    run: <T,>(fn: () => Promise<T>) => metered(fn, async (micros) => {
      const id = await pass;
      if (id) await chargeUsage(id, micros);
    }),
  };
}

app.post('/api/voice/tts', async (req, res, next) => {
  try {
    const body = z.object({ text: z.string().min(1).max(1200), style: z.enum(['warm', 'deep', 'poker']).default('warm'), voice: z.number().int().min(0).max(3).default(0), lang: z.enum(['ko', 'en']).default('ko') }).parse(req.body);
    const m = voiceMeter(req);
    const audio = await m.run(() => synthesize(body.text, body.style, body.voice, body.lang, m.gate));
    // OpenRouter 목소리는 WAV, 나머지는 mp3
    res.set('content-type', audio.subarray(0, 4).toString() === 'RIFF' ? 'audio/wav' : 'audio/mpeg').set('cache-control', 'private, max-age=86400').send(audio);
  } catch (err) {
    next(err);
  }
});

// 답변 녹음은 받아쓴 뒤 바로 버린다 (저장하지 않음). 4분 답변도 5MB 안쪽이다
app.post('/api/voice/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '5mb' }), async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length < 1000) throw new ProviderError('녹음이 너무 짧아요. 다시 답해 주세요.', 400);
    // 영어로 답하기 연습은 ?lang=en
    const m = voiceMeter(req);
    const audio = req.body;
    res.json(await m.run(() => transcribe(audio, String(req.headers['content-type'] ?? 'audio/webm'), req.query.lang === 'en' ? 'en' : 'ko', m.gate)));
  } catch (err) {
    next(err);
  }
});

// 받아 적은 답변의 형태소 (흐린 말끝, 이어 붙인 문장 세기). 글은 저장하지 않는다
app.post('/api/speech/morphs', async (req, res, next) => {
  try {
    if (!morphAvailable()) throw new ProviderError('지금은 문장 분석을 쓸 수 없어요.', 404);
    const body = z.object({ text: z.string().min(1).max(20000) }).parse(req.body);
    res.json({ morphs: await analyzeMorphemes(body.text) });
  } catch (err) {
    next(err);
  }
});

// ───────── 공고 검색 (YIO가 모은 공고, 읽기 전용) ─────────
app.get('/api/jobs/status', async (_req, res) => res.json(await yioStatus()));
app.get('/api/jobs/search', async (req, res, next) => {
  try {
    const q = z
      .object({ q: z.string().max(100).default(''), career: z.string().max(20).optional(), location: z.string().max(20).optional(), cursor: z.string().max(600).optional() })
      .parse(req.query);
    // 첫 쪽이면, 검색어와 이름이 같은 회사가 직접 낸 공고도 따로 모아 준다
    const [result, company, careers] = await Promise.all([
      searchJobs(q.q, { career: q.career, location: q.location, cursor: q.cursor }),
      q.cursor ? Promise.resolve([]) : companyJobs(q.q),
      // 회사 이름이 아니면(예: 영업관리), 회사 채용 사이트 공고 중 검색어가 들어간 것도 함께
      q.cursor ? Promise.resolve({ jobs: [], pending: false }) : careerBoardJobs('', q.q),
    ]);
    const known = new Set(company.map((j) => j.id));
    // 목록에 나온 회사의 정보와 로고를 뒤에서 미리 받아 둔다 (응답은 기다리지 않는다)
    warmFromJobs([...company, ...result.jobs, ...careers.jobs]);
    res.json({ ...result, company, careers: careers.jobs.filter((j) => !known.has(j.id)) });
  } catch (err) {
    next(err);
  }
});
// 회사 채용 사이트(대기업, 공공기관, 외국계, 스타트업)에 지금 열린 공고를 한꺼번에
app.get('/api/jobs/careers', async (req, res, next) => {
  try {
    const q = z.object({ group: z.enum(['대기업', '공공기관', '외국계', '스타트업', '']).default(''), q: z.string().max(60).default('') }).parse(req.query);
    const boards = await careerBoardJobs(q.group, q.q);
    warmFromJobs(boards.jobs);
    res.json(boards);
  } catch (err) {
    next(err);
  }
});
// ───────── 그림으로 올린 채용공고 읽기 ─────────
// 채용 사이트의 공고 그림만 받는다 (아무 주소나 서버가 대신 받지 않게)
const POSTING_IMAGE_HOST = /(^|\.)(jobkorea\.co\.kr|saramin\.co\.kr|saraminimage\.co\.kr|wanted\.co\.kr|jumpit\.co\.kr|incruit\.com|jobplanet\.co\.kr)$/;
async function downloadPostingImage(url: string): Promise<{ data: Buffer; mediaType: string } | null> {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!POSTING_IMAGE_HOST.test(u.hostname)) return null;
    const res = await fetch(u, { headers: { 'User-Agent': 'CareerCenterBot/0.1' }, signal: AbortSignal.timeout(15000) });
    const type = (res.headers.get('content-type') ?? '').split(';')[0];
    if (!res.ok || !/^image\/(jpeg|png|gif|webp)$/.test(type)) return null;
    const data = Buffer.from(await res.arrayBuffer());
    return data.length > 0 && data.length <= 5_000_000 ? { data, mediaType: type } : null;
  } catch {
    return null;
  }
}
async function sliceTall(img: { data: Buffer; mediaType: string }): Promise<{ data: Buffer; mediaType: string }[]> {
  try {
    const meta = await sharp(img.data).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (!w || !h || h <= w * 1.6) return [img];
    const step = Math.round(w * 1.3);
    const overlap = 60;
    const out: { data: Buffer; mediaType: string }[] = [];
    for (let top = 0; top < h && out.length < 10; top += step - overlap) {
      const height = Math.min(step, h - top);
      if (height < 40) break;
      out.push({ data: await sharp(img.data).extract({ left: 0, top, width: w, height }).jpeg({ quality: 88 }).toBuffer(), mediaType: 'image/jpeg' });
    }
    return out;
  } catch {
    return [img];
  }
}
app.post(
  '/api/posting-image',
  route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), images: z.array(z.string().url().max(600)).min(1).max(6) }), async (b, p) => {
    const downloaded = (await Promise.all(b.images.map(downloadPostingImage))).filter((x): x is { data: Buffer; mediaType: string } => !!x);
    // 세로로 아주 긴 공고 그림은 AI가 줄여 보느라 글씨를 못 읽어서, 읽을 수 있는 크기로 잘라 넘긴다
    const images = (await Promise.all(downloaded.map(sliceTall))).flat().slice(0, 10);
    if (!images.length) throw new ProviderError('공고 그림을 받지 못했어요. 원문에서 직접 확인해 주세요.', 422);
    return p.run({
      kind: 'postingImage',
      system: SYSTEM_COACH,
      prompt: `${b.company}의 "${b.role}" 채용공고를 그림으로 올린 것이에요. 그림에 적힌 공고 내용을 글로 옮겨 주세요. 그림에 없는 내용은 지어내지 말고, 문장은 고치지 말고 그대로 옮겨 주세요. 여러 직무를 함께 뽑는 공고면 직무마다 positions에 넣어 주세요.`,
      schema: PostingFromImage,
      images,
      input: b,
    });
  }),
);

// 회사 로고 (회사 홈페이지 아이콘이나 채용 사이트의 회사 로고). 모르면 404, 화면은 첫 글자로 보여 준다
app.get('/api/logo', async (req, res, next) => {
  try {
    const company = z.string().min(1).max(120).parse(req.query.company);
    const postingUrl = z.string().max(600).optional().parse(req.query.url);
    let logo = await logoFor(company);
    // 아직 알아보지 않은 회사면, 화면에 보인 공고나 회사 이름으로 홈페이지와 로고를 알아본다 (잠깐만 기다리고 나머지는 뒤에서)
    if (!logo && !(await companyChecked(company))) {
      await Promise.race([learnLogo(company, postingUrl), new Promise((r) => setTimeout(r, 8000))]);
      logo = await logoFor(company);
    }
    if (!logo) {
      // 알아보는 중일 수 있어서 오래 기억하지 않게 한다
      res.setHeader('Cache-Control', (await companyChecked(company)) ? 'public, max-age=3600' : 'no-store');
      return res.status(404).end();
    }
    res.setHeader('Content-Type', logo.type);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    // SVG 안의 스크립트가 실행되지 않게 막는다
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(logo.data);
  } catch (err) {
    next(err);
  }
});
app.get('/api/jobs/detail/:id', async (req, res, next) => {
  try {
    const job = await jobDetail(z.string().min(1).max(180).parse(req.params.id));
    if (!job) return res.status(404).json({ error: '공고를 찾지 못했어요. 이미 마감됐을 수 있어요.' });
    res.json({ job });
  } catch (err) {
    next(err);
  }
});
// 목표에 담아 둔 공고의 원문을 다시 읽는다 (앱 안 원문 화면). 공고 주소와 회사, 직무만 받는다
app.get('/api/jobs/original', async (req, res, next) => {
  try {
    const q = z.object({ url: z.string().url().max(600), company: z.string().trim().min(1).max(120), role: z.string().trim().max(200).default('') }).parse(req.query);
    const original = await originalOf(q);
    if (!original) return res.status(404).json({ error: '원문을 읽어 오지 못했어요. 채용 사이트에서 열어 볼 수 있어요.' });
    res.json(original);
  } catch (err) {
    next(err);
  }
});
// 공고 회사의 정보 (국민연금 가입 정보, 금융감독원 전자공시). 이름이 맞는 곳이 여러 곳이면 후보를 돌려주고, 고른 것(pick)으로 다시 묻는다
// 회사 보고서: 회사 정보(국민연금 가입 정보, 전자공시 재무)를 AI가 풀어 쓴다. 누를 때만 쓰고, 자료는 화면이 아니라 서버가 다시 모은다
app.post(
  '/api/company/report',
  route(
    z.object({ provider: ProviderIdSchema, name: z.string().trim().min(1).max(120), pick: z.string().max(60).optional(), location: z.string().max(200).default(''), role: z.string().max(200).default(''), posting: z.string().max(8000).default('') }),
    async (b, p) => {
      const found = b.pick === 'none' ? ({ status: 'none' } as const) : await lookupCompany(b.name, b.pick, b.location);
      // 공개 자료를 못 찾은 회사(사용자가 "여기에는 없어요"를 고른 경우 포함)는 공고 글로 확인할 것을 정리한다
      if (found.status !== 'found') {
        if (found.status === 'many') throw new ProviderError('먼저 어느 회사인지 골라 주세요.', 409);
        const report = await p.run({ kind: 'companyReport', system: SYSTEM_COMPANY_REPORT, prompt: unknownCompanyPrompt(b.name, b.location, b.role, b.posting), schema: CompanyReport, input: b });
        return cleanCompanyReport(report, { finance: [], revenueText: null, employees: null });
      }
      const report = await p.run({ kind: 'companyReport', system: SYSTEM_COMPANY_REPORT, prompt: companyReportPrompt(found.info, b.role), schema: CompanyReport, input: b });
      return cleanCompanyReport(report, found.info);
    },
  ),
);
app.get('/api/company', async (req, res, next) => {
  try {
    const q = z.object({ name: z.string().trim().min(1).max(120), pick: z.string().max(60).optional(), location: z.string().max(200).optional() }).parse(req.query);
    const found = await lookupCompany(q.name, q.pick, q.location);
    // 채용 사이트로 알아봤는데 홈페이지를 못 찾은 회사면, 전자공시에 적힌 홈페이지를 로고 찾는 데 쓴다
    const dartHome = found.status === 'found' ? found.info.homepage : null;
    if (dartHome && (await companyChecked(q.name)) && !(await homepageFor(q.name))) await learnHomepage(q.name, dartHome).catch(() => undefined);
    res.json(found);
  } catch (err) {
    next(err);
  }
});
// 내 직무와 기술에 맞는 공고. 사용자 정보 중 관심 직무, 기술, 경력 단계만 받는다
app.post('/api/jobs/recommend', async (req, res, next) => {
  try {
    const jobs = await recommendJobs(JobInterest.parse(req.body.interest));
    warmFromJobs(jobs);
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

// ───────── 다른 지원자와 나누기 (동의한 기기의 익명 기출, 준비한 양. peerQuestions.ts) ─────────
app.use('/api/peer', peerRouter);

// ───────── 기기 간 동기화 (기기에서 암호화한 덩어리만 보관) ─────────
app.get('/api/sync/:id', async (req, res, next) => {
  try {
    const v = await getVault(VaultId.parse(req.params.id));
    if (!v) return res.status(404).json({ error: '아직 동기화한 내용이 없어요.' });
    res.json(v);
  } catch (err) {
    next(err);
  }
});
app.put('/api/sync/:id', async (req, res, next) => {
  try {
    await putVault(VaultId.parse(req.params.id), VaultBody.parse(req.body), req.ip);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ───────── 앱 밖 알림 (웹 푸시) ─────────
const DeviceId = z.string().min(8).max(80);
app.get('/api/push/key', async (_req, res, next) => {
  try {
    res.json({ publicKey: await publicKey() });
  } catch (err) {
    next(err);
  }
});
app.post('/api/push/subscribe', async (req, res, next) => {
  try {
    const b = z.object({ deviceId: DeviceId, subscription: PushSubscriptionSchema }).parse(req.body);
    await subscribe(b.deviceId, b.subscription);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
app.post('/api/push/unsubscribe', async (req, res, next) => {
  try {
    await unsubscribe(z.object({ deviceId: DeviceId }).parse(req.body).deviceId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});
app.post('/api/push/reminders', async (req, res, next) => {
  try {
    const b = z.object({ deviceId: DeviceId, reminders: z.array(Reminder).max(120), prefs: NotifyPrefsSchema.optional() }).parse(req.body);
    res.json({ ok: await setReminders(b.deviceId, b.reminders, b.prefs) });
  } catch (err) {
    next(err);
  }
});
// 새 공고 알림: 관심 직무와 기술을 맞춰 두면 서버가 한 시간마다 새 공고를 확인한다. null이면 끈다
app.post('/api/push/interest', async (req, res, next) => {
  try {
    const b = z.object({ deviceId: DeviceId, interest: JobInterest.nullable() }).parse(req.body);
    res.json({ ok: await setInterest(b.deviceId, b.interest) });
  } catch (err) {
    next(err);
  }
});
app.post('/api/push/test', async (req, res, next) => {
  try {
    res.json({ ok: await sendTest(z.object({ deviceId: DeviceId }).parse(req.body).deviceId) });
  } catch (err) {
    next(err);
  }
});
// 빌드된 웹 앱 제공 (npm start)
const webDist = join(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(webDist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if ((err as { type?: string }).type === 'entity.too.large') return res.status(413).json({ error: '보낸 내용이 너무 커요. 조금 줄여서 다시 해 주세요.' });
  if (err instanceof z.ZodError) return res.status(400).json({ error: '보낸 내용을 다시 확인해 주세요.', issues: err.issues.slice(0, 5) });
  if (err instanceof ProviderError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error(err);
  res.status(500).json({ error: '잠깐 문제가 생겼어요. 다시 해 주세요.' });
});

// 테스트처럼 다른 파일에서 불러올 때는 서버를 띄우지 않는다
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startScheduler();
  warmLocalSpeech();
  const host = process.env.CC_API_HOST || '127.0.0.1';
  const port = Number(process.env.CC_API_PORT || 4411);
  app.listen(port, host, () => {
    console.log(`career-center API http://${host}:${port}`);
    if (isPublic()) console.log(`공개 모드: 구독 CLI 끔, 제공자는 서버가 정함, 속도 제한 ${rateLimitEnabled() ? '켬' : '끔'}. 받는 Host: 루프백, ${process.env.CC_ALLOWED_HOSTS || '(CC_ALLOWED_HOSTS 없음)'}`);
  });
}
