import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { MODEL as CLAUDE_MODEL } from './providers/anthropic-api.ts';
import { MODEL as DEEPSEEK_MODEL } from './providers/deepseek-api.ts';
import { MODEL as OPENROUTER_MODEL } from './providers/openrouter-api.ts';
import { hostGuard, isPublic, LIMITS, rateLimit, rateLimitEnabled } from './security.ts';
import { errorSummary, ProviderError } from './providers/types.ts';
import { voiceStatus } from './voice.ts';
import { warmLocalSpeech } from './local-speech.ts';
import { setCostModel, setVoiceEngines, startPlanPruner } from './plan.ts';
import { startVaultPruner } from './sync.ts';
import { startPeerPruner } from './peerQuestions.ts';
import { trackUserRequests } from './warm/index.ts';
import { startScheduler } from './push.ts';
import { providers } from './routes/shared.ts';
import { planRoutes } from './routes/plan.ts';
import { interviewRoutes } from './routes/interview.ts';
import { coachingRoutes } from './routes/coaching.ts';
import { documentsRoutes } from './routes/documents.ts';
import { practiceRoutes } from './routes/practice.ts';
import { voiceRoutes } from './routes/voice.ts';
import { jobsRoutes } from './routes/jobs.ts';
import { deviceRoutes } from './routes/device.ts';

// 남은 몫을 모의면접 횟수로 셀 때 커리어센터 AI가 실제로 쓰는 모델 값으로 센다
setCostModel(process.env.OPENROUTER_API_KEY ? OPENROUTER_MODEL() : process.env.DEEPSEEK_API_KEY ? DEEPSEEK_MODEL() : CLAUDE_MODEL);
// 모의면접 한 번 값에는 지금 서버가 쓰는 읽어주기와 받아쓰기 값도 들어간다
setVoiceEngines(voiceStatus);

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


app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/providers', async (_req, res) => {
  const list = await Promise.all(Object.values(providers).map((p) => p.status()));
  res.json(list);
});


// ───────── 경로별 속도 제한 (공개 모드에서만, CC_RATE_LIMIT로 바꿀 수 있음) ─────────
app.use('/api/research', rateLimit('research', LIMITS.research));
for (const path of ['/api/research', '/api/questions', '/api/evaluate', '/api/follow-up', '/api/summary', '/api/discovery', '/api/roadmap', '/api/quest-card', '/api/reverse-questions', '/api/reverse-answer', '/api/answer-version', '/api/doc-followups', '/api/debate', '/api/retro', '/api/doc-review', '/api/form-split', '/api/form-rewrite', '/api/tailor', '/api/probe-map', '/api/company-fit', '/api/letter-import', '/api/tough-questions', '/api/gap-answer', '/api/pt', '/api/roleplay', '/api/posting-image'])
  app.use(path, rateLimit('ai', LIMITS.ai));
app.use('/api/voice/tts', rateLimit('tts', LIMITS.tts));
app.use('/api/voice/stt', rateLimit('stt', LIMITS.stt));
app.use('/api/speech/morphs', rateLimit('morph', LIMITS.ai));
app.get('/api/sync/:id', rateLimit('syncRead', LIMITS.syncRead));
app.put('/api/sync/:id', rateLimit('syncWrite', LIMITS.syncWrite));
app.use('/api/push', rateLimit('push', LIMITS.push));
app.use('/api/company', rateLimit('company', LIMITS.company));
app.use('/api/company/report', rateLimit('ai', LIMITS.ai));
app.use('/api/jobs', rateLimit('jobs', LIMITS.jobs));
app.use('/api/logo', rateLimit('logo', LIMITS.logo));


// 기능별 라우트 (routes/). 위의 속도 제한 뒤에 붙인다
planRoutes(app);
interviewRoutes(app);
coachingRoutes(app);
documentsRoutes(app);
practiceRoutes(app);
voiceRoutes(app);
jobsRoutes(app);
deviceRoutes(app);

/** 화면 주소가 아니라 파일 주소인지 (static이 찾지 못하고 넘어온 것) */
export const missingFile = (path: string) => path.startsWith('/assets/') || /\.[A-Za-z0-9]{1,8}$/.test(path.split('/').pop() ?? '');

// 빌드된 웹 앱 제공 (npm start)
const webDist = join(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  // 없는 파일(/assets/ 아래나 확장자가 붙은 주소)은 화면 대신 404를 준다. 옛 빌드의 조각 파일을 HTML로 받아 깨지지 않게
  app.get(/^\/(?!api\/).*/, (req, res) => {
    if (missingFile(req.path)) return res.status(404).type('text/plain').send('Not found');
    res.sendFile(join(webDist, 'index.html'));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if ((err as { type?: string }).type === 'entity.too.large') return res.status(413).json({ error: '보낸 내용이 너무 커요. 조금 줄여서 다시 해 주세요.' });
  if (err instanceof z.ZodError) return res.status(400).json({ error: '보낸 내용을 다시 확인해 주세요.', issues: err.issues.slice(0, 5) });
  if (err instanceof ProviderError) return res.status(err.status).json({ error: err.message, code: err.code });
  // JSON이 깨진 요청. err.body에 보낸 글이 그대로 있어 로그에 남기지 않는다
  if ((err as { type?: string }).type === 'entity.parse.failed') return res.status(400).json({ error: '보낸 내용을 읽지 못했어요. 다시 해 주세요.' });
  // 요청 본문이나 AI 답이 로그에 남지 않게 종류와 짧은 설명만 남긴다
  console.error('요청 처리 오류', errorSummary(err));
  res.status(500).json({ error: '잠깐 문제가 생겼어요. 다시 해 주세요.' });
});

// 테스트처럼 다른 파일에서 불러올 때는 서버를 띄우지 않는다
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startScheduler();
  // 오래된 동기화 보관함, 보관 기간이 지난 나누기, 지난주 IP 해시를 지운다
  startVaultPruner();
  startPeerPruner();
  startPlanPruner();
  warmLocalSpeech();
  const host = process.env.CC_API_HOST || '127.0.0.1';
  const port = Number(process.env.CC_API_PORT || 4411);
  app.listen(port, host, () => {
    console.log(`career-center API http://${host}:${port}`);
    if (isPublic()) console.log(`공개 모드: 구독 CLI 끔, 제공자는 서버가 정함, 속도 제한 ${rateLimitEnabled() ? '켬' : '끔'}. 받는 Host: 루프백, ${process.env.CC_ALLOWED_HOSTS || '(CC_ALLOWED_HOSTS 없음)'}`);
  });
}
