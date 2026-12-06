import type { AnswerFeedback, AnswerRecord, CardDraft, DebriefReview, DiscoveryTurn, FollowUp, InterviewTarget, ProviderStatus, RetroQuestions, RetroReport, SessionSummary } from '@cc/core';
import { demoJob, DEMO_COMPANY, FOLLOW_UP_ASK, insight, POSTING_TEXT, QUESTIONS, roadmap } from './script.ts';

/**
 * 체험판의 가짜 서버. window.fetch를 가로채 /api/* 를 브라우저 안에서 답한다.
 * AI 답은 대본을 돌려주되, 평가와 정리는 사용자가 쓴 답에서 숫자, 내 몫, 결과 문장이 있는지를 재서 점수를 정한다.
 * 그래서 같은 질문에 나아진 답을 쓰면 실제로 점수가 오르고, 같은 답을 쓰면 오르지 않는다.
 */

const NO_SCRIPT = '체험판에는 이 기능의 대본이 없어요. 목표에서 모의면접과 돌아보기를 해 보세요.';
const ONLY_EXAMPLE = `체험판 대본은 예시 회사 ${DEMO_COMPANY}만 있어요. 새 목표에서 예시 공고를 골라 주세요.`;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const clamp = (n: number) => Math.max(20, Math.min(96, Math.round(n)));
const firstSentence = (t: string) => t.trim().split(/(?<=[.!?。])\s+/)[0] ?? t.trim();
const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n).trim() : t.trim());

function measure(text: string) {
  const len = (text.match(/[가-힣A-Za-z0-9]/g) ?? []).length;
  return {
    len,
    num: /\d/.test(text),
    mine: /제가|직접|제 몫|저는 .*(했|맡)/.test(text),
    result: /그 결과|늘었|줄었|올랐|달라졌|마쳤|받았|\d+\s?%/.test(text),
    hedge: text.match(/[^\s.]*(것 같|듯합|듯해)[^\s.]*/)?.[0] ?? null,
  };
}

function scoreOf(text: string) {
  const m = measure(text);
  return clamp(40 + (Math.min(m.len, 90) / 90) * 14 + (m.num ? 14 : 0) + (m.mine ? 8 : 0) + (m.result ? 12 : 0) - (m.hedge ? 6 : 0));
}

function evaluate(b: { question: { id: string; text: string; traitsProbed: string[] }; transcript: string; typed?: boolean; metrics?: { deliveryScore?: number } }): AnswerFeedback {
  const t = b.transcript;
  const m = measure(t);
  const content = scoreOf(t);
  const fit = clamp(content - 3 + (m.num ? 3 : 0));
  const quote = clip(firstSentence(t), 30);
  const improvements = [
    !m.result && `"${quote}" 뒤에 어떻게 달라졌는지 결과를 한 문장 붙여 보세요. 예: "(처음 수치)에서 (바뀐 수치)로 늘었어요"`,
    !m.num && m.result && `"${quote}"에 숫자를 하나 넣어 보세요. 몇 명, 몇 번이면 충분해요`,
    !m.mine && `"${quote}"에서 내가 한 일이 안 보여요. "제가 ~했어요"로 시작해 보세요`,
    m.hedge && `"${m.hedge}"처럼 흐린 말끝은 "~했습니다"로 끊어 말해 보세요`,
  ].filter((x): x is string => !!x);
  if (!improvements.length) improvements.push(`"${quote}" 다음에 이 경험이 이 회사 일과 어떻게 이어지는지 한 문장만 더해 보세요`);
  return {
    contentScore: content,
    deliveryScore: b.metrics?.deliveryScore ?? content,
    fitScore: fit,
    summary: content >= 75 ? '내가 한 일과 결과가 또렷하게 들려요. 이대로 면접관이 되물을 거리가 분명해요.' : '무슨 일이 있었는지는 알겠는데, 내가 한 일과 달라진 결과가 아직 안 들려요.',
    structure: { hasSituation: m.len >= 15, hasAction: m.mine, hasResult: m.result, comment: m.result ? '상황, 한 일, 결과 순서가 보여요.' : '결과 문장이 빠져 있어요.' },
    traitFit: b.question.traitsProbed.map((trait) => ({ trait, level: fit >= 75 ? ('strong' as const) : fit >= 55 ? ('partial' as const) : ('missing' as const), comment: fit >= 75 ? '숫자와 내 몫으로 보여 줬어요.' : '말은 했지만 뒷받침할 이야기가 아직 부족해요.' })),
    awkwardExpressions: m.hedge ? [{ original: m.hedge, suggestion: '~했습니다', reason: '확신 없이 들려요.' }] : [],
    consistencyIssues: [],
    spokenStyle: { soundsMemorized: false, comment: '' },
    strengths: [m.num ? '숫자로 말했어요.' : '질문에 바로 답을 시작했어요.', ...(m.mine ? ['내가 한 일이 들려요.'] : [])],
    improvements,
    improvedAnswer: `${firstSentence(t)} 제가 맡은 일은 (내가 한 일)이었고, 결과는 (처음 수치)에서 (바뀐 수치)로 달라졌습니다.`,
    interviewerNote: {
      impression: content >= 75 ? '자기 몫과 결과를 분명히 말함' : '성실해 보이지만 한 일이 흐릿함',
      liked: m.mine ? '직접 움직인 이야기가 있어요.' : '질문을 피하지 않았어요.',
      concern: m.result ? '' : '그래서 무엇이 달라졌는지 더 듣고 싶어요.',
    },
    followUpQuestion: null,
    cut: [],
  };
}

function summary(b: { answers: AnswerRecord[]; target: InterviewTarget }): SessionSummary {
  const list = b.answers.map((a, i) => ({ a, n: i + 1, score: a.feedback?.contentScore ?? scoreOf(a.transcript) }));
  const overall = list.length ? Math.round(list.reduce((s, x) => s + x.score, 0) / list.length) : 0;
  // 다시 답하기 체험은 꼬리질문보다 원래 질문이 알맞다. 데이터 경험 질문이 약하면 그 질문을 먼저 고른다
  const main = list.filter((x) => !x.a.questionId.endsWith('-f'));
  const data = main.find((x) => x.a.questionId === 'demo-q2' && x.score < 70);
  const worst = data ?? [...(main.length ? main : list)].sort((x, y) => x.score - y.score)[0];
  const noResult = list.filter((x) => !measure(x.a.transcript).result);
  const traits = [...new Set(list.flatMap((x) => x.a.question.traitsProbed))];
  return {
    overallScore: overall,
    headline: overall >= 75 ? '내가 한 일과 결과가 들리기 시작했어요.' : '경험은 있는데 내 몫과 결과가 답에 안 실렸어요.',
    topFix: {
      answerNumber: worst?.n ?? 1,
      quote: worst ? clip(firstSentence(worst.a.transcript), 30) : '',
      problem: '무슨 일을 했는지는 들리는데, 그래서 무엇이 달라졌는지 숫자가 빠져 있어요.',
      rewrite: '끝에 "그 결과 (처음 수치)에서 (바뀐 수치)로 늘었습니다"를 한 문장 붙여 보세요.',
      repeats: noResult.filter((x) => x.n !== worst?.n).slice(0, 2).map((x) => ({ answerNumber: x.n, quote: clip(firstSentence(x.a.transcript), 30) })),
      why: '결과가 없으면 면접관은 끝까지 해 본 적이 없는 사람으로 읽을 수 있어요.',
    },
    topPriorities: ['경험을 말할 때 마지막에 결과 숫자를 한 문장 붙이기', '"제가"로 시작해 내 몫을 먼저 말하기', '"~것 같습니다"를 "~했습니다"로 끊기'],
    nextOne: '경험을 말할 때 마지막에 결과 숫자 한 문장 붙이기',
    traitCoverage: traits.map((trait) => ({ trait, level: overall >= 75 ? ('strong' as const) : ('partial' as const), comment: overall >= 75 ? '답에서 또렷하게 보였어요.' : '말은 했지만 뒷받침할 이야기가 약해요.' })),
    deliveryComment: '글로 답해서 말버릇과 속도는 재지 않았어요. 실제 앱에서 소리 내어 답하면 함께 재요.',
    nextPracticePlan: ['가장 약했던 질문에 지금 바로 다시 답하기', '내일 같은 질문을 소리 내어 한 번 더 하기'],
    verdict: {
      level: overall >= 80 ? 'pass' : overall >= 60 ? 'borderline' : 'notYet',
      reasons: [`${worst?.n ?? 1}번 답에서 내 몫과 결과가 잘 들리지 않았어요.`, `${list.length}개 답 가운데 결과 문장이 있는 답은 ${list.length - noResult.length}개였어요.`],
      levelUp: '가장 약한 답에 결과 숫자 한 문장을 붙여 다시 답해 보세요.',
    },
  };
}

function retroQuestions(): RetroQuestions {
  return {
    questions: [
      { id: 'r1', text: '실제 면접에서 연습과 가장 달랐던 건 뭐였어요?', about: '모의면접 기록과 복기', suggestions: ['꼬리질문이 더 깊었어요', '분위기가 달랐어요'] },
      { id: 'r2', text: '다시 답해 본 질문이 실제로 도움이 됐나요?', about: '같은 질문에 다시 답한 기록', suggestions: ['네, 그대로 꺼냈어요', '비슷한 질문이 없었어요'] },
      { id: 'r3', text: '다음 지원에서 하나만 바꾼다면 뭘까요?', about: '복기에 적은 질문', suggestions: ['회사 현장을 더 알아보기', '결과 숫자 더 챙기기'] },
    ],
  };
}

function retroReport(b: { outcome: 'pass' | 'fail'; company: string; answers: { question: string; answer: string }[] }): RetroReport {
  const said = b.answers.find((a) => a.answer)?.answer ?? '';
  return {
    headline: b.outcome === 'pass' ? `${b.company} 지원은 결과 숫자로 말하는 연습이 실제 면접까지 이어졌어요.` : `${b.company} 지원은 답의 뼈대는 생겼고, 꼬리질문에 버틸 현장 이야기가 더 필요했어요.`,
    gaps: [{ practiced: '자기소개와 데이터 경험을 글로 답하고 한 번 다시 답했어요.', real: '실제 면접은 같은 경험을 더 깊이 물었어요.', realQuote: said.slice(0, 40), lesson: '답 하나마다 "내가 왜 그렇게 판단했는지"까지 준비해 두면 좋아요.' }],
    worked: ['다시 답하며 붙인 결과 숫자를 그대로 꺼낼 수 있었어요.'],
    takeaways: [
      { title: '경험마다 결과 숫자 한 문장 준비하기', how: '다음 공고를 고르면 경험 카드마다 전후 숫자를 먼저 적어 두세요.' },
      { title: '꼬리질문까지 한 번 더 답해 보기', how: '답을 하나 만들면 "그 판단은 누가 내렸나요?"를 스스로 묻고 다시 답해 보세요.' },
      { title: '지원 전에 현장 이야기 하나 만들기', how: '고객을 한 명이라도 직접 만나고, 들은 말을 지원 동기에 넣어 보세요.' },
    ],
    nextQuestions: [
      { question: '그 판단은 누가 내렸고, 본인은 무엇을 하셨어요?', why: '이번 면접에서 내 몫을 더 깊이 물었어요.' },
      { question: '고객 말과 데이터가 다르면 어떻게 하시겠어요?', why: '현장 이야기가 있으면 훨씬 또렷하게 답할 수 있어요.' },
    ],
    closing: '수고 많았어요. 이번에 쌓은 답은 다음 지원에도 그대로 가져가요.',
  };
}

function debriefReview(b: { told: string }): DebriefReview {
  const asked = [...b.told.matchAll(/\[질문\]\s*(.+)\n\[내가 한 답\]\s*(.+)/g)];
  const pairs = asked.length ? asked.map((x) => ({ question: x[1], said: x[2] })) : [{ question: '기억나는 질문', said: b.told }];
  return {
    items: pairs.slice(0, 5).map((p) => ({
      question: p.question,
      said: clip(p.said, 120),
      quote: clip(firstSentence(p.said), 30),
      slip: measure(p.said).num ? ('ok' as const) : ('noNumber' as const),
      heard: measure(p.said).num ? '숫자가 있어 한 일이 믿음직하게 들렸을 거예요.' : '성실해 보이지만, 결과가 어느 정도인지 짐작하기 어려웠을 수 있어요.',
      next: measure(p.said).num ? '' : '제가 (한 일)을 맡았고, 그 결과 (처음 수치)에서 (바뀐 수치)로 달라졌습니다.',
      followUp: '그 일에서 본인 몫은 정확히 무엇이었나요?',
    })),
    pattern: '',
  };
}

const NO_VISUAL = { kind: 'none' as const, title: '', steps: [], compare: { label: '', before: '', after: '' }, items: [], points: [], people: [], draft: { situation: '', action: '', result: '' }, parts: [], picked: { what: '', why: '' }, dropped: [] };
const PLAIN = { visual: NO_VISUAL, input: 'text' as const, inputLabel: '', options: [], scale: { low: '', high: '' } };

function discovery(b: { messages: { role: string }[]; goalHint?: string }): DiscoveryTurn {
  const turns = b.messages.filter((m) => m.role === 'user').length;
  // 모의면접 결과에서 왔으면(experienceLoopFocus) 그 경험에서 비었던 것부터 묻는다
  const gap = /^모의면접에서 .*약했어요\. (.+)부터 물어 주세요\./.exec(b.goalHint ?? '')?.[1];
  if (turns === 0 && gap) return { reply: `면접에서 이 경험이 조금 약하게 들렸어요. ${gap.replace('제가', '내가')}${gap.endsWith('차례로') ? '' : '부터'} 말해 줄래요?`, cards: [], suggestions: ['기억나는 게 있어요', '잘 기억나지 않아요'], multi: false, leads: [], stage: 'action', topic: '', ...PLAIN };
  if (turns === 0) return { reply: '요즘 가장 오래 붙잡았던 일이 있었나요? 수업, 알바, 동아리 뭐든 좋아요.', cards: [], suggestions: [], multi: false, leads: [], stage: 'pick', topic: '', ...PLAIN, input: 'choice', inputLabel: '어디서 한 일인지', options: ['동아리', '아르바이트', '수업 과제', '개인 프로젝트'] };
  if (turns === 1) return { reply: '좋아요. 그때 내가 직접 바꾼 것 하나만 말해 줄래요? 달라진 숫자가 있으면 같이요.', cards: [], suggestions: ['잘 기억나지 않아요'], multi: false, leads: [], stage: 'result', topic: '', ...PLAIN, input: 'beforeAfter', inputLabel: '달라진 숫자' };
  return {
    reply: '말해 준 내용으로 경험 카드 예시를 만들었어요. 실제 앱에서는 쓴 말 그대로 카드가 채워져요.',
    cards: [{ title: '대화로 찾은 경험 (예시)', org: '', period: '', situation: '대화에서 말한 상황이 여기에 들어가요.', action: '제가 직접 바꾼 일이 여기에 들어가요.', result: '달라진 결과가 여기에 들어가요.', skills: [], traits: ['실행력'], role: '', link: '', updates: '' }],
    suggestions: [],
    multi: false,
    leads: [],
    stage: 'deepen',
    topic: '대화로 찾은 경험 (예시)',
    ...PLAIN,
  };
}

function questCard(b: { questTitle: string; result: string }): CardDraft {
  return {
    title: b.questTitle.replace(/ (듣고|하기).*$/, '').slice(0, 30) || '과제로 만든 경험',
    org: '직접 찾아감 (예시)',
    period: '이틀',
    situation: '동네 가게 사장님이 예약을 어떻게 받는지 직접 알아보기로 했어요.',
    action: clip(b.result, 160),
    result: '사장님 세 분의 고민을 한 장으로 정리해 3개 가게에 보여 드렸어요.',
    skills: ['고객 인터뷰'],
    traits: ['현장 감각'],
  };
}

type Handler = (body: any, url: URL) => unknown;

const DEMO_PROVIDER: ProviderStatus = { id: 'anthropic-api', label: '체험판 예시 AI', available: true, detail: '미리 쓴 대본을 재생해요', webResearch: false };

const plan = () => ({
  plan: 'free',
  welcome: false,
  subUntil: null,
  renews: false,
  limitTokens: 100,
  usedTokens: 10,
  leftTokens: 90,
  leftInterviews: 9,
  limitInterviews: 10,
  resetAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
  tickets: 0,
  products: { plans: [], reset: { id: 'reset', title: '한도 리셋권', price: 0 } },
  purchaseOpen: false,
});

const scored = () => ({ ...demoJob(), score: 92, reasons: ['찾는 서비스 기획 직무예요', '신입을 뽑아요'], strong: true });
const isExample = (company?: string) => (company ?? '').replace(/\s/g, '') === DEMO_COMPANY;

/** 답 순서를 알 수 없는 긴 작업일수록 조금 더 기다려서 AI가 돌아가는 모습을 보여 준다 (ms) */
const WAIT: Record<string, number> = {
  'POST /api/research': 1500,
  'POST /api/roadmap': 1500,
  'POST /api/questions': 900,
  'POST /api/evaluate': 1100,
  'POST /api/follow-up': 450,
  'POST /api/summary': 1200,
  'POST /api/retro/questions': 800,
  'POST /api/retro/report': 1200,
  'POST /api/debrief/review': 1000,
  'POST /api/discovery': 600,
  'POST /api/quest-card': 800,
};

const ROUTES: Record<string, Handler> = {
  'GET /api/providers': () => [DEMO_PROVIDER],
  'POST /api/plan/pass': () => ({ pass: 'demo-pass' }),
  'GET /api/plan': plan,
  'GET /api/voice/status': () => ({ tts: 'browser', stt: 'browser', morph: false }),
  'GET /api/jobs/status': () => ({ available: true }),
  'GET /api/jobs/search': () => ({ jobs: [demoJob()], next: null, total: 1, company: [], careers: [] }),
  'GET /api/jobs/careers': () => ({ jobs: [demoJob()], pending: false }),
  'POST /api/jobs/recommend': () => ({ jobs: [scored()] }),
  'GET /api/jobs/original': () => ({ text: POSTING_TEXT, images: [] }),
  'GET /api/company': (_b, url) =>
    isExample(url.searchParams.get('name') ?? '')
      ? {
          status: 'found',
          info: { name: DEMO_COMPANY, employees: null, asOf: null, hires12: null, leaves12: null, months: [], industry: '동네 가게 예약 앱 (가상)', address: '체험용 가상 회사예요', ceo: null, founded: null, homepage: null, listed: null, finance: [], business: null, revenueText: null, sources: ['site'] },
        }
      : { status: 'none' },
  'POST /api/research': (b) => {
    if (!isExample(b.target?.company)) throw new HttpError(400, ONLY_EXAMPLE);
    return insight(b.target.company);
  },
  'POST /api/roadmap': (b) => {
    if (!isExample(b.goal?.company)) throw new HttpError(400, ONLY_EXAMPLE);
    return roadmap((b.cards ?? []).map((c: { title: string }) => c.title));
  },
  'POST /api/questions': (b) => ({
    questions: QUESTIONS.slice(0, Math.max(1, Math.min(QUESTIONS.length, b.target?.questionCount ?? 3))).map(({ weak: _w, strong: _s, ask, ...rest }) => ({ ...rest, text: ask(b.target?.company || '이 회사') })),
  }),
  'POST /api/follow-up': (b): FollowUp => (b.question?.id === 'demo-q2' ? { followUpQuestion: FOLLOW_UP_ASK, quote: clip(firstSentence(b.transcript ?? ''), 20) || null, probe: 'myPart' } : { followUpQuestion: null, quote: null, probe: null }),
  'POST /api/evaluate': evaluate,
  'POST /api/summary': summary,
  'POST /api/quest-card': questCard,
  'POST /api/retro/questions': retroQuestions,
  'POST /api/retro/report': retroReport,
  'POST /api/debrief/review': debriefReview,
  'POST /api/discovery': discovery,
  'POST /api/reverse-questions': () => ({
    items: [
      { question: '입사하면 첫 달에 어떤 문제를 맡게 되나요?', why: '바로 일할 준비가 됐다는 인상을 줘요.' },
      { question: '사장님을 직접 만날 기회가 얼마나 있나요?', why: '현장에 관심이 있다는 게 보여요.' },
      { question: '최근에 데이터 때문에 접은 기능이 있나요?', why: '일하는 방식을 구체적으로 알 수 있어요.' },
      { question: '기획자와 개발자는 언제 처음 의견을 나누나요?', why: '협업을 진지하게 본다는 게 드러나요.' },
      { question: '이 직무에서 잘한다는 건 어떤 모습인가요?', why: '기대치를 먼저 확인하는 질문이에요.' },
    ],
  }),
  'POST /api/answer-version': (b) => ({ text: QUESTIONS[0].strong, keywords: ['문제를 숫자로', '12개에서 5개', '30명에서 52명'], usedCards: (b.profileDigest ?? '').includes('동아리') ? ['동아리 신청 폼 개선'] : [] }),
  'POST /api/doc-followups': () => ({ items: [{ sentence: '자소서의 숫자가 나온 문장', question: '그 숫자는 어떻게 재셨어요?', prepare: '잰 방법을 한 문장으로 준비해요.' }], readiness: { complete: true, note: '체험판 예시예요.', missing: [] } }),
  'POST /api/push/reminders': () => ({ ok: true }),
  'POST /api/push/interest': () => ({ ok: true }),
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

async function handle(url: URL, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const key = `${method} ${url.pathname}`;
  await wait(WAIT[key] ?? 40, init?.signal);
  if (url.pathname.startsWith('/api/jobs/detail/')) return json(200, { job: demoJob() });
  const route = ROUTES[key];
  if (!route) return json(503, { error: url.pathname.startsWith('/api/sync') || url.pathname.startsWith('/api/push') ? '체험판에서는 기기 연결과 알림을 쓰지 않아요.' : NO_SCRIPT });
  try {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    return json(200, await route(body, url));
  } catch (e) {
    return json(e instanceof HttpError ? e.status : 500, { error: (e as Error).message });
  }
}

/** 앱의 어떤 요청도 이 페이지 밖으로 나가지 않게 한다 */
export function installFakeServer() {
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin !== window.location.origin) return Promise.resolve(json(503, { error: '체험판에서는 외부로 요청을 보내지 않아요.' }));
    if (url.pathname.startsWith('/api/')) return handle(url, init);
    return real(input, init);
  };
}
