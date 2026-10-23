import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { AnswerFeedback, CompanyInsight, QuestionSet, SessionSummary, type ProviderId } from '@cc/core';
import { AnthropicApiProvider } from './providers/anthropic-api.ts';
import { ChatGPTSubscriptionProvider, ClaudeSubscriptionProvider } from './providers/subscription-cli.ts';
import { DemoProvider } from './providers/demo.ts';
import { ProviderError, type AIProvider } from './providers/types.ts';
import { evaluatePrompt, questionsPrompt, researchPrompt, summaryPrompt, SYSTEM_COACH } from './prompts.ts';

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
  questionCount: z.number().int().min(3).max(12).default(6),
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
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, profileDigest: z.string().max(60000).default('') }), async (b, p) => {
    const out = await p.run({
      kind: 'questions',
      system: SYSTEM_COACH,
      prompt: questionsPrompt(b.target, b.insight, b.profileDigest, b.target.questionCount),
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
  route(z.object({ provider: ProviderIdSchema, target: Target, insight: CompanyInsight, answers: z.array(z.any()).max(30) }), (b, p) =>
    p.run({
      kind: 'summary',
      system: SYSTEM_COACH,
      prompt: summaryPrompt(b.target, b.insight, b.answers),
      schema: SessionSummary,
      input: b,
    }),
  ),
);

// 빌드된 웹 앱 제공 (npm start)
const webDist = join(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(webDist, 'index.html')));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) return res.status(400).json({ error: '요청 형식이 올바르지 않습니다.', issues: err.issues.slice(0, 5) });
  if (err instanceof ProviderError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

const host = process.env.CC_API_HOST || '127.0.0.1';
const port = Number(process.env.CC_API_PORT || 4411);
app.listen(port, host, () => console.log(`career-center API http://${host}:${port}`));
