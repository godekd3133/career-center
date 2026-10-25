import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { AnswerFeedback, AnswerVersion, CardDraft, DocFollowUps, CompanyInsight, DiscoveryTurn, QuestionSet, ReverseQuestions, RoadmapPlan, SessionSummary, type ProviderId } from '@cc/core';
import { AnthropicApiProvider } from './providers/anthropic-api.ts';
import { ChatGPTSubscriptionProvider, ClaudeSubscriptionProvider } from './providers/subscription-cli.ts';
import { DemoProvider } from './providers/demo.ts';
import { ProviderError, type AIProvider } from './providers/types.ts';
import { synthesize, transcribe, voiceStatus } from './voice.ts';
import { answerVersionPrompt, docFollowUpsPrompt, discoveryPrompt, evaluatePrompt, questCardPrompt, questionsPrompt, researchPrompt, reverseQuestionsPrompt, roadmapPrompt, summaryPrompt, SYSTEM_COACH } from './prompts.ts';

const providers: Record<ProviderId, AIProvider> = {
  'claude-subscription': new ClaudeSubscriptionProvider(),
  'chatgpt-subscription': new ChatGPTSubscriptionProvider(),
  'anthropic-api': new AnthropicApiProvider(),
  demo: new DemoProvider(),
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
  format: z.enum(['one', 'pt', 'panel']).optional(),
});

const app = express();
app.use(express.json({ limit: '2mb' }));

const route =
  <T extends z.ZodType>(schema: T, handler: (body: z.infer<T>, provider: AIProvider) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = schema.parse(req.body);
      const provider = providers[(body as { provider: ProviderId }).provider];
      res.json(await handler(body, provider));
    } catch (err) {
      next(err);
    }
  };

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/providers', async (_req, res) => {
  res.json(await Promise.all(Object.values(providers).map((p) => p.status())));
});

app.post(
  '/api/research',
  route(z.object({ provider: ProviderIdSchema, target: Target, profileDigest: z.string().max(60000).default('') }), async (b, p) => {
    const status = await p.status();
    return p.run({
      kind: 'research',
      system: SYSTEM_COACH,
      prompt: researchPrompt(b.target, b.profileDigest, status.webResearch),
      schema: CompanyInsight,
      web: status.webResearch,
      input: b,
    });
  }),
);

app.post(
  '/api/questions',
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, profileDigest: z.string().max(60000).default(''), weaknesses: z.array(z.string().max(200)).max(10).default([]) }), async (b, p) => {
    const out = await p.run({
      kind: 'questions',
      system: SYSTEM_COACH,
      prompt: questionsPrompt(b.target, b.insight, b.profileDigest, b.target.questionCount, b.weaknesses),
      schema: QuestionSet,
      input: b,
    });
    // id는 서버에서 다시 매겨 중복을 막는다
    return { questions: out.questions.map((q, i) => ({ ...q, id: `q${i + 1}`, timeLimitSec: Math.min(240, Math.max(30, q.timeLimitSec || 90)) })) };
  }),
);

app.post(
  '/api/evaluate',
  route(
    z.object({
      provider: ProviderIdSchema,
      target: Target,
      insight: CompanyInsight,
      question: z.any(),
      transcript: z.string().max(20000),
      metrics: z.any(),
      profileDigest: z.string().max(60000).default(''),
      tone: z.enum(['cheer', 'plain', 'direct']).optional(),
    }),
    (b, p) =>
      p.run({
        kind: 'evaluate',
        system: SYSTEM_COACH,
        prompt: evaluatePrompt(b),
        schema: AnswerFeedback,
        input: b,
      }),
  ),
);

app.post(
  '/api/summary',
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, answers: z.array(z.any()).max(30), tone: z.enum(['cheer', 'plain', 'direct']).optional() }), (b, p) =>
    p.run({
      kind: 'summary',
      system: SYSTEM_COACH,
      prompt: summaryPrompt(b.target, b.insight, b.answers, b.tone),
      schema: SessionSummary,
      input: b,
    }),
  ),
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
    }),
    (b, p) => p.run({ kind: 'discovery', system: SYSTEM_COACH, prompt: discoveryPrompt(b), schema: DiscoveryTurn, input: b }),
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
    (b, p) => p.run({ kind: 'roadmap', system: SYSTEM_COACH, prompt: roadmapPrompt(b), schema: RoadmapPlan, input: b }),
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

app.post(
  '/api/doc-followups',
  route(z.object({ provider: ProviderIdSchema, company: z.string().max(200), role: z.string().max(200), docText: z.string().min(20).max(40000) }), (b, p) =>
    p.run({ kind: 'docFollowUps', system: SYSTEM_COACH, prompt: docFollowUpsPrompt(b), schema: DocFollowUps, input: b }),
  ),
);

// ───────── 음성 ─────────
app.get('/api/voice/status', (_req, res) => res.json(voiceStatus()));

app.post('/api/voice/tts', async (req, res, next) => {
  try {
    const body = z.object({ text: z.string().min(1).max(1200), style: z.enum(['warm', 'deep', 'poker']).default('warm') }).parse(req.body);
    const audio = await synthesize(body.text, body.style);
    res.set('content-type', 'audio/mpeg').set('cache-control', 'private, max-age=86400').send(audio);
  } catch (err) {
    next(err);
  }
});

// 답변 녹음은 받아쓴 뒤 바로 버린다 (저장하지 않음)
app.post('/api/voice/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '30mb' }), async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length < 1000) throw new ProviderError('녹음이 너무 짧아요. 다시 답해 주세요.', 400);
    res.json(await transcribe(req.body, String(req.headers['content-type'] ?? 'audio/webm')));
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
  if (err instanceof z.ZodError) return res.status(400).json({ error: '보낸 내용을 다시 확인해 주세요.', issues: err.issues.slice(0, 5) });
  if (err instanceof ProviderError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: '잠깐 문제가 생겼어요. 다시 해 주세요.' });
});

const host = process.env.CC_API_HOST || '127.0.0.1';
const port = Number(process.env.CC_API_PORT || 4411);
app.listen(port, host, () => console.log(`career-center API http://${host}:${port}`));
