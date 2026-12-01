import type { BrowserContext, Page, Route } from '@playwright/test';

/**
 * E2E에서 쓰는 가짜 API와 기록 심기.
 * AI 답은 모두 여기서 정한 값이라 실행할 때마다 같다. 정하지 않은 /api 요청은 503으로 돌려준다 (밖으로 나가지 않는다)
 */

/** 가짜 서버 받아쓰기가 돌려주는 글 (e2e/fixtures/answer-ko.wav에 녹음한 말과 같다) */
export const STT_TEXT = '저는 신청 폼을 고쳐서 신청자를 두 배로 늘렸습니다.';
export const SUMMARY_HEADLINE = '내가 한 일과 결과가 들리기 시작했어요.';
/** 정리가 오면 보고서 맨 위 "이것 하나만 고쳐 봐요"에 보이는 말 */
export const SUMMARY_FIX = '결과 숫자가 한 번 빠졌어요.';

export interface MockApi {
  /** 지금까지 받은 요청 (메서드와 경로) */
  calls: string[];
  count(path: string): number;
  /** 연결이 끊긴 동안이면 true. 가로챈 요청은 브라우저의 오프라인 흉내와 상관없이 답하므로 직접 끊는다 */
  offline: boolean;
}

/**
 * 연결을 끊거나 잇는다. 브라우저를 오프라인으로 두고(navigator.onLine, online 이벤트),
 * 가로챈 /api 요청도 연결 실패로 돌려준다
 */
export async function setOffline(context: BrowserContext, api: MockApi, offline: boolean): Promise<void> {
  api.offline = offline;
  await context.setOffline(offline);
}

function feedback(transcript: string, score: number) {
  return {
    contentScore: score,
    deliveryScore: score,
    fitScore: score - 2,
    summary: `받은 답: ${transcript.slice(0, 20)}`,
    structure: { hasSituation: true, hasAction: true, hasResult: true, comment: '상황, 한 일, 결과 순서가 보여요.' },
    traitFit: [{ trait: '숫자로 판단하기', level: 'strong', comment: '숫자로 보여 줬어요.' }],
    awkwardExpressions: [],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '' },
    strengths: ['숫자로 말했어요.'],
    improvements: ['이 경험이 회사 일과 어떻게 이어지는지 한 문장 더해 보세요'],
    improvedAnswer: transcript,
    interviewerNote: { impression: '자기 몫이 분명함', liked: '직접 움직였어요.', concern: '' },
    followUpQuestion: null,
    cut: [],
  };
}

function summary(count: number) {
  return {
    overallScore: 78,
    headline: SUMMARY_HEADLINE,
    topFix: { answerNumber: 1, quote: '', problem: '결과 숫자가 한 번 빠졌어요.', rewrite: '끝에 결과 숫자를 붙여 보세요.', repeats: [], why: '결과가 있으면 끝까지 해 본 사람으로 들려요.' },
    topPriorities: ['결과 숫자 한 문장 붙이기'],
    nextOne: '결과 숫자 한 문장 붙이기',
    traitCoverage: [{ trait: '숫자로 판단하기', level: 'strong', comment: '잘 보였어요.' }],
    deliveryComment: '속도가 알맞았어요.',
    nextPracticePlan: ['가장 약한 답 다시 하기'],
    verdict: { level: 'borderline', reasons: [`${count}개 답을 봤어요.`], levelUp: '결과 숫자를 붙여 보세요.' },
  };
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** /api/* 를 가로챈다. stt가 'server'면 서버 받아쓰기가 있는 것처럼, 'browser'면 없는 것처럼 */
export async function mockApi(page: Page, opts: { stt: 'server' | 'browser' } = { stt: 'browser' }): Promise<MockApi> {
  const calls: string[] = [];
  const api: MockApi = { calls, count: (path) => calls.filter((c) => c.endsWith(` ${path}`)).length, offline: false };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (api.offline) return route.abort('internetdisconnected');
    const key = `${req.method()} ${url.pathname}`;
    calls.push(key);
    const body = (() => {
      try {
        return req.postDataJSON() ?? {};
      } catch {
        return {};
      }
    })();
    switch (key) {
      case 'GET /api/providers':
        return json(route, 200, [{ id: 'anthropic-api', label: '시험용 AI', available: true, detail: '', webResearch: false }]);
      case 'POST /api/plan/pass':
        return json(route, 200, { pass: 'e2e-pass' });
      case 'GET /api/plan':
        return json(route, 200, { plan: 'free', welcome: false, subUntil: null, renews: false, limitTokens: 100, usedTokens: 0, leftTokens: 100, leftInterviews: 9, limitInterviews: 10, resetAt: new Date(Date.now() + 86_400_000).toISOString(), tickets: 0, products: { plans: [], reset: { id: 'reset', title: '한도 리셋권', price: 0 } }, purchaseOpen: false });
      case 'GET /api/voice/status':
        return json(route, 200, { tts: 'browser', stt: opts.stt === 'server' ? 'openai' : 'browser', morph: false });
      case 'POST /api/voice/stt':
        return json(route, 200, { text: STT_TEXT, words: [], engine: 'openai', verbatim: false });
      case 'POST /api/follow-up':
        return json(route, 200, { followUpQuestion: null, quote: null, probe: null });
      case 'POST /api/evaluate': {
        const transcript = String(body.transcript ?? '');
        return json(route, 200, feedback(transcript, transcript.length > 20 ? 82 : 60));
      }
      case 'POST /api/summary':
        return json(route, 200, summary((body.answers ?? []).length));
      default:
        return json(route, 503, { error: '시험에서는 쓰지 않는 기능이에요.' });
    }
  });
  return api;
}

/**
 * 프로필, 설정, 진행 중인 면접 하나를 기록 저장소에 심고 그 면접 화면을 연다.
 * 질문과 회사 정보는 체험판 대본(src/demo/script.ts)을 개발 서버에서 바로 불러 쓴다
 */
export async function seedInterview(page: Page, opts: { typed: boolean; questionCount?: number }): Promise<string> {
  await page.addInitScript((typed) => {
    try {
      localStorage.setItem('cc.answerModeChosen', '1');
      if (typed) localStorage.setItem('cc.answerTyped', '1');
      else localStorage.removeItem('cc.answerTyped');
      // 보관함 켜기 안내 창이 뜨지 않게
      localStorage.setItem('cc.syncNudge.v1', JSON.stringify({ times: 99, lastAt: 999 }));
    } catch {
      /* 시험 브라우저는 저장소를 쓸 수 있다 */
    }
  }, opts.typed);
  // 답이 쌓이면 햄스터가 자라는 축하 창이 뜬다. 뜨면 닫고 이어 간다
  await page.addLocatorHandler(page.getByRole('dialog', { name: '햄스터가 자랐어요' }), async (dialog) => {
    await dialog.getByRole('button', { name: '계속하기' }).click();
  });
  // 처음 여는 기기는 시작 흐름으로 보내서, 보내지 않는 약관 화면에서 기록을 심는다
  await page.goto('/#/legal');
  await page.waitForFunction(() => !!document.querySelector('#root')?.childElementCount, null, { timeout: 30_000 });
  const id = await page.evaluate(async (count) => {
    const at = (p: string) => import(/* @vite-ignore */ p);
    const { kv } = await at('/src/lib/kv.ts');
    const demo = await at('/src/demo/script.ts');
    const now = new Date().toISOString();
    const target = { company: demo.DEMO_COMPANY, role: demo.DEMO_ROLE, jobPostingText: demo.POSTING_TEXT, extraNotes: '', interviewType: 'personality', questionCount: count, interviewerStyle: 'warm', format: 'one', language: 'ko' };
    const questions = demo.QUESTIONS.slice(0, count).map(({ weak: _w, strong: _s, ask, ...q }: Record<string, unknown> & { ask: (c: string) => string }) => ({ ...q, text: ask(demo.DEMO_COMPANY) }));
    const sessionId = `e2e-${Date.now()}`;
    const session = { id: sessionId, createdAt: now, provider: 'anthropic-api', target, insight: demo.insight(demo.DEMO_COMPANY), questions, answers: [], status: 'in-progress', kind: 'drill' };
    kv.setItem('cc.profile.v1', JSON.stringify(demo.demoProfile()));
    kv.setItem('cc.settings.v1', JSON.stringify({ provider: 'anthropic-api', providerChosen: true, speakQuestions: false, handsFree: false, onboarded: true, firstRunAt: now, coachTone: 'plain' }));
    kv.setItem('cc.sessions.v1', JSON.stringify([session]));
    await kv.flush();
    return sessionId;
  }, opts.questionCount ?? 3);
  // 주소(쿼리)를 바꿔 새로 연다. 해시만 바꾸면 페이지가 다시 열리지 않는다
  await page.goto(`/?e2e=1#/interview/${id}`);
  return id;
}

/** 면접장 앞에서 들어가고, 들어가는 연출은 건너뛴다 */
export async function enterRoom(page: Page): Promise<void> {
  await page.getByRole('button', { name: '면접장 들어가기' }).click();
  await page
    .getByRole('button', { name: '바로 시작하기' })
    .click({ timeout: 5000 })
    .catch(() => undefined);
}

/** 저장된 면접 기록 하나 (앱이 쓰는 저장소에서 그대로 읽는다) */
export function readSession(page: Page, id: string) {
  return page.evaluate(async (sid) => {
    const m = '/src/lib/store.ts';
    const { getSession } = await import(/* @vite-ignore */ m);
    return getSession(sid) as unknown as { answers: { transcript: string; feedback?: { contentScore: number }; offlinePending?: Record<string, unknown>; metrics: { durationSec: number; charCount: number; voice?: unknown } }[]; status: string; summary?: unknown };
  }, id);
}

/**
 * 개발 서버는 화면을 열 때 받아 오므로, 연결을 끊기 전에 그동안 열 화면을 미리 받아 둔다.
 * (운영 빌드는 서비스 워커가 앱 파일을 기기에 저장해 둬서 끊겨도 열린다)
 */
export async function preload(page: Page, modules: string[]): Promise<void> {
  await page.evaluate(async (list) => {
    for (const m of list) await import(/* @vite-ignore */ m);
  }, modules);
}
