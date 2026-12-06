import type {
  StructureQuestions,
  FollowUp,
  FollowUpProbe,
  CharUnit,
  TailorReview,
  LetterImportResult,
  DebateFeedback,
  DebateSetup,
  CardDraft,
  DiscoveryTurn,
  RoadmapPlan,
  AnswerFeedback,
  RubricKind,
  AnswerRecord,
  CompanyInsight,
  FormQuestions,
  FormRewriteDraft,
  FormQuestionInput,
  InterviewQuestion,
  InterviewTarget,
  ProviderId,
  ProviderStatus,
  SessionSummary,
  SpeechMetrics,
  PostingFromImage,
  RetroAnswer,
  RetroOutcome,
  RetroQuestions,
  RetroReport,
  DocReview,
  DocReviewLetter,
} from '@cc/core';
import type { PtTopic } from '@cc/core';
import { cameraForCoach, type CameraData } from '@cc/core';
import type { GapAnswer, ToughQuestions } from '@cc/core';
import type { CodeQuestions, PickedCode } from '@cc/core';
import type { DebriefReview, ScreenQuestions } from '@cc/core';
import type { PauseSpan, TimedSegment } from '@cc/core';
import type { CompanyFitPlan, CompanyFitArgs, PortfolioArgs, PortfolioDeck, PortfolioDraft } from '@cc/core';
import type { MismatchNote, Probe, ProbeKind } from '@cc/core';
import type { GroupLine, GroupQuestion, GroupReview, GroupStyle, StoryDraft, StoryGoal, StoryNext, StoryTurn } from '@cc/core';
import type { NumberDrillNext, NumberDrillWrap, NumberTurn } from '@cc/core';
import type { SalaryAsker, SalaryInterviewerLine, SalaryLine, SalaryReview, SalaryScene } from '@cc/core';
import type { RoleplayContext, RoleplayLine, RoleplayReview, RoleplaySetup, RoleplayTurn } from '@cc/core';
import { ensurePass, PLAN_EVENT, storedPass, TIRED_EVENT } from './plan.ts';
import type { CompanyReport } from './company.ts';


/** AI를 고르기 전에 AI 기능을 쓰려 할 때 보여 줄 말 */
export const NEED_AI = 'AI 구독을 먼저 골라 주세요. 설정에서 고를 수 있어요.';

/** 연봉 이야기 연습 요청. current와 offer는 사용자가 쓴 그대로 */
export interface SalaryTalkArgs {
  provider: ProviderId;
  company: string;
  role: string;
  asker: SalaryAsker;
  scene: SalaryScene;
  current: string;
  offer: string;
  history: SalaryLine[];
}

/** 성과 숫자 털기 요청 */
export type NumberDrillArgs = { provider: ProviderId; line: string; context: string; company: string; role: string; turns: NumberTurn[] };

export const OFFLINE = '서버에 연결하지 못했어요. 잠시 후 다시 해 주세요.';

/**
 * 그림처럼 fetch를 거치지 않는 /api 주소. 모바일 앱은 화면과 서버 주소가 달라서 서버 주소(VITE_API_BASE)를 앞에 붙인다.
 * fetch로 부르는 /api 요청은 main.tsx가 알아서 바꿔 준다.
 */
export function apiUrl(path: string): string {
  const base = import.meta.env.VITE_API_BASE as string | undefined;
  return base ? base.replace(/\/$/, '') + path : path;
}

/** 서버가 오류 문구 없이 실패했을 때 보여 줄 말 */
function statusMessage(status: number): string {
  if (status === 413) return '보낸 내용이 너무 길어요. 조금 줄여서 다시 해 주세요.';
  if (status === 429) return '요청이 많이 몰렸어요. 잠시 후 다시 해 주세요.';
  if (status >= 500) return '서버에서 문제가 생겼어요. 잠시 후 다시 해 주세요.';
  return '요청을 처리하지 못했어요. 다시 한 번 해 주세요.';
}

/** fetch가 연결 단계에서 실패하면 TypeError를 던진다. 취소(AbortError)는 그대로 둔다 */
async function send(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (err) {
    if (err instanceof TypeError) throw new Error(OFFLINE);
    throw err;
  }
}

/** AI 호출을 기다리는 기본 시간. 서버 제한 시간(6분)보다 짧게 둔다 */
const DEFAULT_TIMEOUT_MS = 4 * 60_000;
/** 오래 걸리는 호출(회사 알아보기, 로드맵, 면접 정리) */
const LONG_TIMEOUT_MS = 5 * 60_000;
/** 회사 컨셉 덱: 컨셉을 잡고 장을 동시에 그려서 오래 걸린다 */
const DECK_TIMEOUT_MS = 8 * 60_000;

function timeoutMessage(ms: number): string {
  return `${Math.round(ms / 60_000)}분이 지나도 답이 오지 않아 멈췄어요. 잠시 후 다시 해 주세요.`;
}

/**
 * 목소리 데이터(SpeechMetrics.voice)는 기기에만 둔다. 답 평가나 면접 정리처럼 말하기 지표를 함께 싣는 요청이 어디서 오든, 서버로 보내기 전에 뺀다.
 * 읽어 주기 요청의 voice(면접관 목소리 번호)는 숫자라 그대로 간다
 */
const withoutVoiceData = (key: string, value: unknown) =>
  key === 'voice' && !!value && typeof value === 'object' && 'contour' in value
    ? undefined
    : // 카메라 데이터(SpeechMetrics.camera)는 믿을 만할 때 숫자 몇 개만 AI 코치의 참고값으로 보낸다. 흐름(timeline)은 빼고, 영상과 얼굴 표지점은 처음부터 남기지 않는다
      key === 'camera' && !!value && typeof value === 'object' && 'timeline' in value
      ? cameraForCoach(value as CameraData)
      : value;

/**
 * JSON을 보내고 받는다.
 * signal로 취소하면 AbortError를 그대로 던지고, 제한 시간이 지나면 한국어 안내로 바꿔 던진다.
 */
async function post<T>(path: string, body: unknown, signal?: AbortSignal, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  // AI 구독을 고르기 전에는 서버에 묻지 않는다
  if ((body as { provider?: ProviderId })?.provider === 'demo') throw new Error(NEED_AI);
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const onAbort = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // 커리어센터 AI는 이 기기의 구독 이용권으로 주간 사용량을 센다
    const provider = (body as { provider?: ProviderId })?.provider;
    const ours = provider === 'anthropic-api';
    // 공개 서버의 ChatGPT 구독(테스트용)도 이용권이 있는 기기만 쓴다
    // 커리어센터 AI는 구독하지 않아도 무료 몫이 있으니, 이용권이 없으면 먼저 받는다
    const pass = ours ? await ensurePass().catch(() => null) : provider === 'chatgpt-subscription' ? storedPass() : null;
    const headers: Record<string, string> = { 'content-type': 'application/json', ...(pass ? { 'x-cc-pass': pass } : {}) };
    const res = await send(path, { method: 'POST', headers, body: JSON.stringify(body, withoutVoiceData), signal: ctrl.signal });
    const data = await res.json().catch(() => ({}));
    if (ours) window.dispatchEvent(new Event(PLAN_EVENT));
    // 본문을 읽다 끊기면 json()이 빈 값으로 끝나므로 여기서 다시 확인한다
    if (ctrl.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!res.ok) {
      const { error, code } = data as { error?: string; code?: string };
      if (code === 'tired' || code === 'need-plan') {
        window.dispatchEvent(new CustomEvent(TIRED_EVENT, { detail: code }));
        // 오류가 아니라 안내라서, 창(TiredSheet)이 설명하는 동안 화면에는 빨간 오류로 띄우지 않게 이름을 붙인다 (useBusy)
        throw Object.assign(new Error(error || statusMessage(res.status)), { name: 'RestError' });
      }
      throw new Error(error || statusMessage(res.status));
    }
    return data as T;
  } catch (err) {
    if (timedOut && !signal?.aborted) throw new Error(timeoutMessage(timeoutMs));
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * 답변 평가에 서버가 함께 주는 값.
 * - skipped: 너무 짧거나(short) 한국어 면접에서 영어로 한 답(english)이라 AI가 보지 않고 정해 둔 평가를 줬다
 * - rubricKind: 어느 채점표로 매겼는지 (situation은 상황 판단 질문: 판단 기준, 우선순위, 위험과 대안을 본다)
 */
export type EvaluatedFeedback = AnswerFeedback & { skipped?: 'short' | 'english'; rubricKind?: RubricKind };

/** 살펴보지 않은 답에 보여 줄 말 (서버 answerGate.ts와 같다) */
export const SKIPPED_MESSAGE = {
  short: '답이 너무 짧아서 살펴볼 수 없었어요. 한 번 더 말해 볼까요?',
  english: '한국어 면접이에요. 한국어로 다시 답해 볼까요?',
} as const;

/** 저장된 평가가 살펴보지 않은 답이면 그 까닭 */
export const skippedOf = (fb: AnswerFeedback | undefined): 'short' | 'english' | undefined => (fb as EvaluatedFeedback | undefined)?.skipped;

export const api = {
  providers: async (): Promise<ProviderStatus[]> => {
    const res = await send('/api/providers');
    if (!res.ok) throw new Error(OFFLINE);
    return res.json();
  },
  /** 그림으로 올린 채용공고를 AI가 글로 옮긴다 */
  /** 회사 정보를 AI가 풀어 쓴 보고서. 자료는 서버가 회사 이름으로 다시 모은다 */
  companyReport: (args: { provider: ProviderId; name: string; pick?: string; location: string; role: string; posting?: string }, signal?: AbortSignal) =>
    post<CompanyReport>('/api/company/report', args, signal),
  postingImage: (provider: ProviderId, company: string, role: string, images: string[], signal?: AbortSignal) =>
    post<PostingFromImage>('/api/posting-image', { provider, company, role, images: images.slice(0, 6) }, signal),
  /** company: 공고 화면에서 고른 회사와 근무 지역. 서버가 회사 정보(업종, 규모)를 찾아 조사에 넣는다 */
  research: (provider: ProviderId, target: InterviewTarget, profileDigest: string, signal?: AbortSignal, company: { pick?: string; location?: string } = {}) =>
    post<CompanyInsight>('/api/research', { provider, target, profileDigest, company }, signal, LONG_TIMEOUT_MS),
  /**
   * avoidQuestions: 최근 연습에서 이미 물은 질문 (거의 같은 질문은 서버가 바꿔 묻는다). 60개, 한 줄 300자까지
   * mismatches: 서류끼리 어긋난 곳 (core goalMismatches). 있으면 서버가 그걸 묻는 질문을 하나 넣는다. 3개까지
   */
  questions: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, profileDigest: string, weaknesses: string[], signal?: AbortSignal, gaps: string[] = [], avoidQuestions: string[] = [], mismatches: MismatchNote[] = []) =>
    post<{ questions: InterviewQuestion[] }>(
      '/api/questions',
      {
        provider,
        target,
        insight,
        profileDigest,
        weaknesses,
        gaps,
        ...(avoidQuestions.length ? { avoidQuestions: avoidQuestions.slice(0, 60).map((q) => q.slice(0, 300)) } : {}),
        ...(mismatches.length ? { mismatches: mismatches.slice(0, 3).map((m) => ({ quote: m.quote.slice(0, 300), reason: m.reason.slice(0, 300), question: m.question.slice(0, 300) })) } : {}),
      },
      signal,
    ),
  /** 면접 끝 역질문 차례: 지원자가 한 질문에 면접관이 답한다 */
  reverseAnswer: (args: { provider: ProviderId; target: InterviewTarget; insight?: CompanyInsight; question: string; style?: InterviewTarget['interviewerStyle'] }, signal?: AbortSignal) =>
    post<{ answer: string }>('/api/reverse-answer', args, signal),
  discovery: (
    args: {
      provider: ProviderId;
      messages: { role: 'coach' | 'user'; text: string }[];
      profileDigest: string;
      existingTitles: string[];
      goalHint: string;
      /** 지원 목표 직무와 희망 직무 (직무마다 파고들 것을 고른다) */
      roles?: string[];
      /** 이력서, 포트폴리오, 예전 자소서 원문 */
      sources?: string;
      /** 경험 카드 (이 대화에서 만든 카드는 thisChat) */
      cards?: { id: string; title: string; org: string; period: string; situation: string; action: string; result: string; role: string; thisChat: boolean }[];
    },
    signal?: AbortSignal,
  ) =>
    post<DiscoveryTurn>('/api/discovery', args, signal),
  roadmap: (args: { provider: ProviderId; goal: { company: string; role: string; postingText: string }; insight: CompanyInsight; cards: { title: string; summary: string }[]; weaknesses: string[] }, signal?: AbortSignal) =>
    post<RoadmapPlan>('/api/roadmap', args, signal, LONG_TIMEOUT_MS),
  reverseQuestions: (args: { provider: ProviderId; company: string; role: string; insight: CompanyInsight; postingText: string }, signal?: AbortSignal) =>
    post<{ items: { question: string; why: string }[] }>('/api/reverse-questions', args, signal),
  answerVersion: (args: { provider: ProviderId; company: string; role: string; kind: string; seconds: number; question: string; insight: CompanyInsight; profileDigest: string; styleSample: string }, signal?: AbortSignal) =>
    post<{ text: string; keywords: string[]; usedCards: string[] }>('/api/answer-version', args, signal),
  /** 영어 자기소개 초안. unsure는 바탕 글에 없는 숫자 (사용자가 확인한다) */
  answerVersionEn: (args: { provider: ProviderId; company: string; role: string; seconds: number; question: string; koreanVersion: string; profileDigest: string }, signal?: AbortSignal) =>
    post<{ text: string; keywords: string[]; usedCards: string[]; unsure: string[]; tooLong: boolean }>('/api/answer-version/en', args, signal),
  docFollowUps: (args: { provider: ProviderId; company: string; role: string; docText: string }, signal?: AbortSignal) =>
    post<{ items: { sentence: string; question: string; prepare: string }[]; readiness?: { complete: boolean; note: string; missing: string[] } }>('/api/doc-followups', args, signal),
  /** 붙여 넣은 양식 글이나 양식 사진(data URL)에서 문항과 글자 수를 나눈다 */
  formSplit: (args: { provider: ProviderId; text: string; images: string[] }, signal?: AbortSignal) => post<FormQuestions>('/api/form-split', args, signal),
  /** 내 이력서, 자소서, 고른 경험 카드로 자소서 한 편(free)이나 양식 문항마다 답(form)을 쓴다 */
  formRewrite: (
    args: { provider: ProviderId; mode: 'form' | 'free'; company: string; role: string; postingText: string; traits: string; profileDigest: string; pastWriting: string; extraFacts: string; questions: FormQuestionInput[] },
    signal?: AbortSignal,
  ) => post<FormRewriteDraft>('/api/form-rewrite', args, signal, LONG_TIMEOUT_MS),
  /** 내가 쓴 자소서(doc='resume'이면 표준 이력서 줄)를 공고와 인재상에 맞춰 고칠 곳을 고른다 */
  tailor: (
    args: { provider: ProviderId; company: string; role: string; postingText: string; traits: string; question: string; limit: number; unit: CharUnit; text: string; cards: { title: string; detail: string }[]; doc?: 'letter' | 'resume' },
    signal?: AbortSignal,
  ) => post<TailorReview>('/api/tailor', args, signal, LONG_TIMEOUT_MS),
  /** 면접관이 찌를 곳 지도: 자소서 문장마다 면접관이 파고들 곳과 꼬리질문 */
  probeMap: (
    args: {
      provider: ProviderId;
      company: string;
      role: string;
      postingText: string;
      requirements: string[];
      question: string;
      text: string;
      otherLetters: string[];
      cards: { title: string; detail: string }[];
      resume: string;
      rules: { quote: string; kind: ProbeKind }[];
    },
    signal?: AbortSignal,
  ) => post<{ probes: Probe[] }>('/api/probe-map', args, signal, LONG_TIMEOUT_MS),
  /** 이 회사에 맞추기: 회사 세 줄, 가장 맞는 내 이야기 하나, 첫 문단에 꺼낼 이야기 한 줄 */
  companyFit: (args: CompanyFitArgs & { provider: ProviderId }, signal?: AbortSignal) => post<CompanyFitPlan>('/api/company-fit', args, signal, LONG_TIMEOUT_MS),
  portfolio: (args: PortfolioArgs & { provider: ProviderId }, signal?: AbortSignal) => post<PortfolioDraft>('/api/portfolio', args, signal, DECK_TIMEOUT_MS),
  masterPortfolio: (args: { provider: ProviderId; role: string; cards: PortfolioArgs['cards'] }, signal?: AbortSignal) => post<PortfolioDraft>('/api/portfolio/master', args, signal, LONG_TIMEOUT_MS),
  /** 만든 포트폴리오(맞춤본이나 마스터)를 지원자 피드백대로 고친 새 판 */
  revisePortfolio: (args: Omit<PortfolioArgs, 'master' | 'masterWhy'> & { provider: ProviderId; master: boolean; feedback: string; draft: PortfolioDraft }, signal?: AbortSignal) =>
    post<PortfolioDraft>('/api/portfolio/revise', args, signal, LONG_TIMEOUT_MS),
  /** 맞춤본 내용을 회사 컨셉으로 장 구성, 배치, 디자인까지 새로 그린 덱 */
  portfolioDeck: (
    args: {
      provider: ProviderId;
      company: string;
      role: string;
      postingText: string;
      research: string;
      draft: PortfolioDraft;
      facts: { name: string; role: string; contacts: string[]; education: string[]; certs: string[]; timeline: { id: string; period: string; org: string; role: string; title: string }[]; hasPhoto: boolean };
      feedback?: string;
      previous?: { motif: string; css: string };
    },
    signal?: AbortSignal,
  ) => post<PortfolioDeck>('/api/portfolio/deck', args, signal, DECK_TIMEOUT_MS),
  /** 떨어진 서류 돌아보기: 낸 자소서와 공고를 비교해 덜 보인 것과 다음에 바꿀 것 하나 */
  docReview: (
    args: { provider: ProviderId; company: string; role: string; postingText: string; traits: string; letters: DocReviewLetter[]; noNews: boolean },
    signal?: AbortSignal,
  ) => post<DocReview>('/api/doc-review', args, signal, LONG_TIMEOUT_MS),
  /** 예전에 낸 자소서를 회사, 문항별 답으로 나누고 경험 카드 초안을 뽑는다 */
  letterImport: (args: { provider: ProviderId; text: string; cards: { title: string; detail: string }[] }, signal?: AbortSignal) =>
    post<LetterImportResult>('/api/letter-import', args, signal, LONG_TIMEOUT_MS),
  debateSetup: (args: { provider: ProviderId; company: string; role: string; insight: CompanyInsight }, signal?: AbortSignal) =>
    post<DebateSetup>('/api/debate/setup', args, signal),
  /** cutIn: 내 말이 길어져 끼어드는 참가자가 말을 자르는 발언, wrapUp: 사회자가 결론을 재촉한 뒤 */
  debateTurn: (args: { provider: ProviderId; setup: DebateSetup; history: { speaker: string; text: string }[]; speaker: string; round: number; cutIn?: boolean; wrapUp?: boolean }, signal?: AbortSignal) =>
    post<{ utterance: string }>('/api/debate/turn', args, signal),
  debateEvaluate: (args: { provider: ProviderId; company: string; role: string; setup: DebateSetup; history: { speaker: string; text: string }[] }, signal?: AbortSignal) =>
    post<DebateFeedback>('/api/debate/evaluate', args, signal),
  questCard: (args: { provider: ProviderId; questTitle: string; questWhy: string; target: string; result: string; company: string; role: string }, signal?: AbortSignal) =>
    post<CardDraft>('/api/quest-card', args, signal),
  evaluate: (args: {
    provider: ProviderId;
    target: InterviewTarget;
    insight: CompanyInsight;
    question: InterviewQuestion;
    transcript: string;
    metrics: SpeechMetrics;
    profileDigest: string;
    tone?: 'cheer' | 'plain' | 'direct';
    /** 글로 쓴 답변. 말버릇, 말속도, 시간은 평가하지 않는다 */
    typed?: boolean;
    /** 이 면접에서 아직 남은 질문 문구. 꼬리질문이 겹치지 않게 */
    upcoming?: string[];
    /** 꼬리질문 답이면 앞 질문과 답, 면접관이 집은 말 */
    followUpOf?: { question: string; transcript: string; quote: string | null; probe: FollowUpProbe | null };
    /** 말로 한 답의 받아쓰기 조각 시간과 끊김. 외운 듯 빨라진 구간을 잰다 */
    segments?: TimedSegment[];
    pauses?: PauseSpan[];
    /** 이 면접의 앞 답들. 여러 답에 똑같이 되풀이된 말을 찾는다 */
    earlier?: { transcript: string; typed?: boolean }[];
  }, signal?: AbortSignal) => post<EvaluatedFeedback>('/api/evaluate', args, signal),
  /** 답변 직후 꼬리질문만 빠르게 (평가 전체는 따로). asked는 이 면접에서 이미 파고든 말, profileDigest는 내 서류(답에 없는 숫자를 서류로 잇는다), prevProbe는 영어 연습의 두 번째 꼬리질문일 때 앞 꼬리질문 종류 */
  followUp: (args: { provider: ProviderId; target: InterviewTarget; question: InterviewQuestion; transcript: string; upcoming?: string[]; asked?: string[]; prevProbe?: FollowUpProbe | null; profileDigest?: string; chain?: { depth: number; max: number } }, signal?: AbortSignal) =>
    post<FollowUp>('/api/follow-up', args, signal),
  /** PT 면접: 발표 주제와 상황 자료 한 묶음 */
  ptTopic: (args: { provider: ProviderId; target: InterviewTarget; insight: CompanyInsight; seed?: string; prepMin?: number }, signal?: AbortSignal) => post<PtTopic>('/api/pt/topic', args, signal),
  /** PT 면접: 발표를 듣고 질의응답 질문 */
  ptQna: (args: { provider: ProviderId; target: InterviewTarget; topic: PtTopic; transcript: string; count?: number }, signal?: AbortSignal) => post<{ questions: string[] }>('/api/pt/qna', args, signal),
  summary: (provider: ProviderId, target: InterviewTarget, insight: CompanyInsight, answers: AnswerRecord[], tone?: 'cheer' | 'plain' | 'direct', signal?: AbortSignal) =>
    post<SessionSummary>('/api/summary', { provider, target, insight, answers, tone }, signal, LONG_TIMEOUT_MS),
  /** 연봉 이야기 연습: 면접관(대표나 인사 담당자)의 다음 말 */
  salaryTurn: (args: SalaryTalkArgs, signal?: AbortSignal) => post<SalaryInterviewerLine>('/api/salary/turn', args, signal),
  /** 연봉 이야기 연습: 내 말을 인용한 고칠 점 하나 */
  salaryReview: (args: SalaryTalkArgs, signal?: AbortSignal) => post<SalaryReview>('/api/salary/review', args, signal, LONG_TIMEOUT_MS),
  /** 성과 숫자 털기: 이력서 한 줄을 파고드는 다음 질문 */
  numberNext: (args: NumberDrillArgs, signal?: AbortSignal) => post<NumberDrillNext>('/api/number-drill/next', args, signal),
  /** 성과 숫자 털기: 답을 모아 다시 쓴 한 줄 (사용자가 말한 숫자만) */
  numberWrap: (args: NumberDrillArgs, signal?: AbortSignal) => post<NumberDrillWrap>('/api/number-drill/wrap', args, signal),
  /** 내 화면으로 포트폴리오 면접: 올린 화면을 보고 디자인 결정을 묻는 질문 5개와 화면 설명 */
  screenQuestions: (args: { provider: ProviderId; role: string; company: string; project: string; images: string[]; captions: string[] }, signal?: AbortSignal) =>
    post<ScreenQuestions>('/api/screens/questions', args, signal, LONG_TIMEOUT_MS),
  /** 경험을 질문으로 끌어내기: 다음 짧은 질문 하나 (더 물을 게 없으면 null) */
  storyNext: (args: { provider: ProviderId; goal: StoryGoal; role: string; turns: StoryTurn[] }, signal?: AbortSignal) => post<StoryNext>('/api/story/next', args, signal),
  /** 경험을 질문으로 끌어내기: 말한 사실만으로 만든 1분 답과 경험 카드 칸 */
  storyDraft: (args: { provider: ProviderId; goal: StoryGoal; role: string; turns: StoryTurn[] }, signal?: AbortSignal) => post<StoryDraft>('/api/story/draft', args, signal),
  /** 조별 인성면접: 질문과 AI 지원자 넷의 답 (마지막 손 드는 질문 포함) */
  groupSetup: (args: { provider: ProviderId; role: string; company: string }, signal?: AbortSignal) =>
    post<{ questions: GroupQuestion[]; members: { name: string; style: GroupStyle; intro: string; answers: string[]; closing: string }[] }>('/api/group/setup', args, signal, LONG_TIMEOUT_MS),
  /** 조별 인성면접: 끝난 뒤 내 답을 다른 지원자 답 사이에서 돌아보기 */
  groupReview: (args: { provider: ProviderId; role: string; questions: { text: string }[]; lines: GroupLine[]; compare: string }, signal?: AbortSignal) => post<GroupReview>('/api/group/review', args, signal),
  /** 면접 본 날 말로 털어놓은 질문과 답을 면접관 자리에서 다시 듣고 정리 */
  debriefReview: (args: { provider: ProviderId; company: string; role: string; round: string; format: string; postingText: string; traits: string[]; told: string }, signal?: AbortSignal) =>
    post<DebriefReview>('/api/debrief/review', args, signal, LONG_TIMEOUT_MS),
  /** 내 코드로 기술면접: 고른 파일을 보고 "왜 이렇게 짰어요?" 질문 5개 */
  codeQuestions: (args: { provider: ProviderId; repo: string; role: string; company: string; unity: boolean; files: PickedCode[] }, signal?: AbortSignal) =>
    post<CodeQuestions>('/api/code/questions', args, signal, LONG_TIMEOUT_MS),
  /** 구조를 글로 적고 묻기: 적은 화살표를 집어 "이건 왜 이쪽을 참조해요?" 질문 5개 */
  structureQuestions: (args: { provider: ProviderId; structure: string; role: string; project: string }, signal?: AbortSignal) =>
    post<StructureQuestions>('/api/code/structure', args, signal, LONG_TIMEOUT_MS),
  /** 내 이력에서 나올 곤란한 질문 (공백기, 계약 만료, 짧은 근무 등) */
  toughQuestions: (args: { provider: ProviderId; digest: string; company: string; role: string; postingText: string; today: string }, signal?: AbortSignal) =>
    post<ToughQuestions>('/api/tough-questions', args, signal, LONG_TIMEOUT_MS),
  gapAnswer: (
    args: { provider: ProviderId; digest: string; gapLine: string; question: string; did: string; prepared: string; ready: string; company: string; role: string; postingText: string },
    signal?: AbortSignal,
  ) => post<GapAnswer>('/api/gap-answer', args, signal, LONG_TIMEOUT_MS),
  /** 지원 돌아보기: 앱 기록을 보고 햄스터가 물을 질문을 고른다 */
  retroQuestions: (args: { provider: ProviderId; outcome: RetroOutcome; digest: string }, signal?: AbortSignal) => post<RetroQuestions>('/api/retro/questions', args, signal),
  /** 지원 돌아보기 리포트. real은 실제 전형에서 있었던 말(복기 질문, 메모) */
  retroReport: (args: { provider: ProviderId; outcome: RetroOutcome; digest: string; company: string; role: string; answers: RetroAnswer[]; real: string[] }, signal?: AbortSignal) =>
    post<RetroReport>('/api/retro/report', args, signal, LONG_TIMEOUT_MS),
  /** 영업 롤플레이: 고객과 파는 것, 숨은 사정. 지원한 회사가 없으면 기본 상황 */
  roleplaySetup: (args: { provider: ProviderId; context: RoleplayContext | null; avoid?: string[] }, signal?: AbortSignal) => post<RoleplaySetup>('/api/roleplay/setup', args, signal),
  /** 영업 롤플레이: 내 말을 듣고 고객이 하는 말 */
  roleplayTurn: (args: { provider: ProviderId; setup: RoleplaySetup; history: RoleplayLine[]; last: boolean; revealed: boolean }, signal?: AbortSignal) => post<RoleplayTurn>('/api/roleplay/turn', args, signal),
  /** 영업 롤플레이 결과 */
  roleplayReview: (args: { provider: ProviderId; setup: RoleplaySetup; history: RoleplayLine[]; revealed: boolean; elapsedSec: number; longTurns: number }, signal?: AbortSignal) =>
    post<RoleplayReview>('/api/roleplay/review', args, signal, LONG_TIMEOUT_MS),
};
