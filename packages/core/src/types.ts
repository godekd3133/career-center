import type { AnswerFeedback, CompanyInsight, FollowUpProbe, InterviewQuestion, SessionSummary } from './schemas.ts';
import type { SpeechMetrics } from './speech.ts';
import type { ResumeInfo } from './resume.ts';
import type { ResumeVersion } from './resumeVersion.ts';
import type { PastLetter } from './letterImport.ts';
import type { PtState } from './pt.ts';
import type { DriveState } from './driving.ts';

export type ProviderId = 'claude-subscription' | 'chatgpt-subscription' | 'anthropic-api' | 'demo';

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  available: boolean;
  detail: string;
  /** 회사 조사 시 웹 검색을 사용할 수 있는지 */
  webResearch: boolean;
}

export interface Experience {
  id: string;
  title: string;
  org: string;
  period: string;
  situation: string;
  action: string;
  result: string;
  skills: string[];
  /** 어디서 만들어졌는지: 온보딩/경험 발굴 인터뷰/퀘스트 완료/직접 입력/예전 자소서에서 뽑음 */
  origin?: 'discovery' | 'quest' | 'manual' | 'resume' | 'letter';
  traits?: string[];
  questId?: string;
  evidenceUrl?: string;
  /** 이 일에서 맡은 역할 (경력기술서의 역할 칸) */
  role?: string;
  /** 내가 세운 기준이나 절차 (포트폴리오의 기준 칸) */
  criteria?: string;
  /** 함께 일한 사람과 나눈 일 (포트폴리오의 협업 칸) */
  collab?: string;
  /** 맡은 범위 ("가맹점 약 100곳 관리") */
  scope?: string;
  /** 포트폴리오 숫자 상자. 바뀌기 전과 뒤 (전이 없으면 뒤만) */
  metric?: ExperienceMetric;
  createdAt?: string;
}

export interface ExperienceMetric {
  label: string;
  before: string;
  after: string;
}

export interface ResumeItem {
  id: string;
  kind: 'cert' | 'experience';
  /** 자격증 이름이나 경험 카드 id */
  sourceId: string;
  addedAt: string;
}

/** 지금 상황: 면접이 잡힘, 지원할 곳을 찾는 중, 아직 막막함 */
export type Situation = 'interview' | 'searching' | 'unsure' | '';

export interface Profile {
  name: string;
  careerStage: 'student' | 'new-grad' | 'junior' | 'mid' | 'senior' | '';
  /** 시작 흐름에서 고른 지금 상황. 첫 할 일을 정하는 데 쓴다. 예전 기록에는 없다 */
  situation?: Situation;
  desiredRoles: string[];
  strengths: string[];
  workStyle: string[];
  motivation: string;
  experiences: Experience[];
  skills: string[];
  resumeText: string;
  portfolioText: string;
  /** 퀘스트로 제출하거나 직접 적은 자격증. 앱이 진위를 확인하지 않는다 */
  certifications?: { name: string; date: string; questId?: string }[];
  /** 사용자가 "이력서에 넣기"로 고른 항목만 모은 이력서 초안 */
  resumeDraft?: ResumeItem[];
  /** AI가 경험 전부를 사례로 다듬은 마스터 포트폴리오 (공고 없이). 없으면 화면은 경험 칸 그대로 보여 준다 */
  masterPortfolio?: import('./portfolio.ts').PortfolioDoc;
  /** 이력서 디자인에서 고른 템플릿과 따로 적은 연락처, 학력, 소개 */
  resumeInfo?: ResumeInfo;
  /** 예전에 다른 회사에 낸 자소서 답 (예전 자소서로 경험 카드 만들기에서 넣음). 공고에 맞춰 고치기에서 다시 찾는다 */
  pastLetters?: PastLetter[];
  /** 회사마다 낸 이력서와 경력기술서 버전 (resumeVersion.ts) */
  resumeVersions?: ResumeVersion[];
  /** 준비 과제에 하루 쓸 수 있는 시간(분). 처음 계획을 짤 때 한 번 묻는다 (questPlan.ts) */
  prepMinutesPerDay?: number;
  updatedAt: string;
}

/** 모의면접 세 갈래: 회사 인재상으로 사람을 보는 면접, 공고의 일로 직무를 보는 면접, 내 이력서와 자소서를 파고드는 면접 */
export type MockFocus = 'talent' | 'role' | 'resume';

export interface InterviewTarget {
  company: string;
  role: string;
  jobPostingText: string;
  /** 사용자가 직접 붙여넣은 인재상/기출 메모 */
  extraNotes: string;
  interviewType: 'personality' | 'technical' | 'mixed';
  /** 무엇을 중심으로 묻는지: 인재상(talent), 직무(role), 내 서류(resume). 없으면 섞어서 묻는다 */
  focus?: MockFocus;
  questionCount: number;
  /** 면접관 스타일: 다정함, 꼬리를 무는, 무표정, 압박(전제를 되묻고 숫자를 끝까지 묻는다) */
  interviewerStyle?: 'warm' | 'deep' | 'poker' | 'pressure';
  /** 면접 형식: 1:1, PT 발표, 다대일, 임원면접(회사 사업을 묻는 다대일), AI 면접(화면 속 AI에게 정해진 시간 안에 답하기) */
  format?: 'one' | 'pt' | 'panel' | 'exec' | 'ai';
  /** 답하는 언어. 'en'이면 질문과 꼬리질문, 읽어 주기, 받아쓰기가 영어다 (설명과 보고서는 한국어). 없으면 한국어 */
  language?: 'ko' | 'en';
  /** 내 코드로 기술면접이면 지원자가 고른 파일 묶음(줄 번호 붙임). 꼬리질문과 평가 때 면접관이 이 코드를 본다 (codeAsk.ts) */
  codeContext?: string;
  /** 내 화면으로 포트폴리오 면접이면 화면마다 지원자가 적은 한 줄과 AI가 본 것. 꼬리질문과 평가 때 면접관이 본다 (screenAsk.ts) */
  screenContext?: string;
  /** 외국인 지원자 질문 연습이면 true. 꼬리질문과 평가가 한국어 문법보다 뜻이 통했는지, 되물어 확인했는지를 본다 (foreignAsk.ts) */
  foreignApplicant?: boolean;
  /** 질문 읽어 주기 속도. 외국인 지원자 질문 연습에서만 고른다. 없으면 보통 */
  speechPace?: 'slow' | 'normal' | 'fast';
  /** 경험을 끌어내 만든 1분 답을 소리 내어 해 보는 연습이면 그 1분 답과 지원자가 말한 사실. 평가 때 고칠 점을 하나만 고른다 (storyDig.ts) */
  storyContext?: string;
  /** 구조를 글로 적고 묻기면 지원자가 적은 클래스와 부르는 방향. 꼬리질문과 평가 때 면접관이 본다 (structureAsk.ts) */
  structureContext?: string;
}

export interface TimedSegment {
  text: string;
  startMs: number;
  endMs: number;
}

export interface PauseSpan {
  startMs: number;
  durationMs: number;
}

/** 면접 중 질문. 꼬리질문이면 앞 답변에서 집은 말(quote)과 묻는 종류(probe)를 함께 둔다 */
export type SessionQuestion = InterviewQuestion & {
  followUp?: { quote: string | null; probe: FollowUpProbe | null; /** 내부 표시: 짚은 서류 구절. 같은 구절을 두 번 묻지 않게 */ docQuote?: string | null };
  /** 어려울 만한 단어와 쉬운 한국어 풀이. 면접 화면에서 눌러 본다 (외국인 지원자 질문 연습) */
  glossary?: { word: string; easy: string }[];
};

export interface AnswerRecord {
  questionId: string;
  question: SessionQuestion;
  transcript: string;
  /** 음성 인식 중간 결과까지 포함한 원문(필러가 최종 결과에서 지워지는 경우 대비) */
  rawTranscript: string;
  segments: TimedSegment[];
  pauses: PauseSpan[];
  durationMs: number;
  metrics: SpeechMetrics;
  /** 말 대신 글로 답했는지. 글로 답하면 말버릇, 시간, 끊김은 재지 않는다 */
  typed?: boolean;
  feedback?: AnswerFeedback;
  feedbackError?: string;
  /** 소리로 찾은 "음~" 같은 머뭇거림 구간 (녹음 시작부터 ms). 받아 적은 글에 머뭇거림이 없을 때만 잰다 */
  filledPauses?: { startMs: number; durationMs: number }[];
  /** 답한 시각. 같은 날 곧바로 다시 답했는지 볼 때 쓴다 (예전 기록에는 없다) */
  answeredAt?: string;
  /** 사용자가 "이 평가 틀렸어요"를 누른 시각. 이 평가에서 나온 약점은 약점 지도와 다음 연습에 넣지 않는다 (evalCheck.ts) */
  feedbackDisputed?: string;
  /** 질문 글을 가리고 듣기만 하며 답했는지 (진행 방식 "질문 듣기만 하기") */
  listenOnly?: boolean;
  /** 답하기 전에 질문을 다시 들은 횟수 ("다시 들려 주세요") */
  replays?: number;
  /** 연결이 끊긴 동안 한 답이라 서버 받아쓰기나 평가를 아직 못 받았다는 표시. 다시 연결되면 저장된 녹음으로 이어서 받고 지운다 (웹 lib/pendingAnswers.ts) */
  offlinePending?: OfflinePending;
}

/** 연결이 끊겨 못 받은 것 */
export interface OfflinePending {
  /** 서버 받아쓰기를 못 받았다 (녹음만 기기에 있다) */
  stt: boolean;
  /** 평가를 못 받았다 */
  eval: boolean;
  /** 표시한 시각 */
  since: string;
  /** 녹음이 있는 기기. 다른 기기에서는 이어서 받지 않는다 */
  device?: string;
  /** 다시 연결된 뒤 저절로 한 번 다시 해 봤는지. 평가 한도를 아끼려고 저절로는 한 번만 한다 */
  autoTried?: boolean;
  /** 이어서 받기를 그만뒀다: 녹음이 지워졌다 */
  gaveUp?: 'audio-gone';
}

/** 믿고 쓸 평가. "이 평가 틀렸어요"를 누른 평가는 점수, 비교, 다시 묻기 어디에도 넣지 않는다 */
export function trustedFeedback(a: Pick<AnswerRecord, 'feedback' | 'feedbackDisputed'>): AnswerFeedback | undefined {
  return a.feedbackDisputed ? undefined : a.feedback;
}

export interface InterviewSession {
  id: string;
  createdAt: string;
  provider: ProviderId;
  target: InterviewTarget;
  insight: CompanyInsight;
  questions: SessionQuestion[];
  answers: AnswerRecord[];
  summary?: SessionSummary;
  status: 'in-progress' | 'completed';
  goalId?: string;
  /** 'drill'은 연습 탭에서 한 연습이에요. 약점 지도와 말하기 성장에는 들어가고, 목표 단계와 지원 기록에는 들어가지 않아요 */
  kind?: 'goal' | 'drill';
  /** 연습 종류: 오늘의 3분 면접, 모르는 질문 받아치기, 약점 질문, 내 이력에서 나올 곤란한 질문, 내 코드로 기술면접, 내 화면으로 포트폴리오 면접, 외국인 지원자 질문 연습, 경험으로 만든 1분 답, 공백기 30초 답, 구조를 글로 적고 묻기 */
  drill?: 'daily' | 'unknown' | 'weakness' | 'tough' | 'code' | 'screens' | 'foreign' | 'story' | 'gap' | 'structure';
  /** 내 자소서 문장에서 나온 질문 하나만 답하는 짧은 연습. 꼬리질문과 전체 정리 없이 답 평가가 끝나면 바로 결과로 간다 */
  single?: boolean;
  /** 이 면접을 글로 답하기로 시작할지. 서류 합격 직후 첫 연습처럼 말할 준비가 안 된 때 (없으면 지난번 고른 방법) */
  startTyped?: boolean;
  /** 이 면접을 시작할 때 지난번에 정해 둔 한 가지 */
  focus?: NextOne;
  /** 이 면접을 마치고 정한 다음 한 가지 */
  nextOne?: NextOne;
  /** 면접 전날 30분 연습으로 시작한 면접이면 지금 어느 단계인지. 나갔다 와도 여기서 이어 간다 */
  rehearsal?: { step: RehearsalStep; retryQuestionId?: string };
  /** PT 면접을 주제 보기, 준비, 발표, 질의응답 순서로 하는 중이면 지금 단계와 주제. 나갔다 와도 여기서 이어 간다 */
  pt?: PtState;
  /** 차 안에서 핸즈프리로 하는 모의면접이면 지금 진행 중인지 멈췄는지. 멈췄으면 다시 열 때 남은 질문부터 이어 간다 */
  driving?: DriveState;
  /** 면접 끝 역질문 차례: 지원자가 물은 것과 면접관 답. 건너뛰었으면 skipped */
  reverseTurn?: { question?: string; answer?: string; skipped?: boolean };
  /** 약점 지도에 넣은 첫 답 (질문 id와 평가까지 넣었는지). 면접을 마친 뒤 늦게 온 평가를 한 번만 더하려고 둔다 */
  weaknessApplied?: { q: string; feedback: boolean }[];
  /** 면접 뒤 돌아보기에서 한 일: 약했던 답의 경험을 대화로 채운 때, 돌아보기를 넘긴 때 (careerLoop.ts) */
  loopReview?: { filledAt?: string; skippedAt?: string };
}

/** 면접 전날 30분 연습의 단계: 회사와 질문 훑기, 질문 답하기, 결과 보기, 한 번 더 답하기, 끝 */
export type RehearsalStep = 'brief' | 'answer' | 'result' | 'retry' | 'done';

/** 다음 면접에서 고칠 한 가지 */
export interface NextOne {
  /** 약점 지도 항목. 비어 있으면 AI 정리가 정한 행동이라 지켰는지 재지 않는다 */
  key: string;
  label: string;
  title: string;
  fromSessionId: string;
}

export interface ProfileDigest {
  text: string;
}

const SITUATION_TEXT: Record<Situation, string> = { interview: '면접 일정이 잡혀 있음', searching: '지원할 곳을 찾는 중', unsure: '무엇부터 할지 정하지 못함', '': '' };

/** 프롬프트에 넣을 프로필 요약. 비어 있으면 빈 문자열 — 이력서 없이도 면접은 가능해야 한다. */
export function digestProfile(p: Profile | null | undefined): string {
  if (!p) return '';
  const lines: string[] = [];
  if (p.name) lines.push(`이름: ${p.name}`);
  if (p.careerStage) lines.push(`경력 단계: ${p.careerStage}`);
  if (p.situation) lines.push(`지금 상황: ${SITUATION_TEXT[p.situation]}`);
  if (p.desiredRoles.length) lines.push(`희망 직무: ${p.desiredRoles.join(', ')}`);
  if (p.strengths.length) lines.push(`스스로 꼽은 강점: ${p.strengths.join(', ')}`);
  if (p.workStyle.length) lines.push(`일하는 방식: ${p.workStyle.join(', ')}`);
  if (p.skills.length) lines.push(`기술/도구: ${p.skills.join(', ')}`);
  if (p.certifications?.length) lines.push(`자격증: ${p.certifications.map((c) => `${c.name}${c.date ? ` (${c.date})` : ''}`).join(', ')}`);
  if (p.motivation) lines.push(`지원 동기/커리어 목표: ${p.motivation}`);
  for (const e of p.experiences) {
    lines.push(
      `경험 - ${e.title} (${e.org}${e.period ? `, ${e.period}` : ''}): 상황 ${e.situation || '-'}${e.criteria ? ` / 기준 ${e.criteria}` : ''} / 행동 ${e.action || '-'}${e.collab ? ` / 협업 ${e.collab}` : ''} / 결과 ${e.result || '-'}${e.scope ? ` / 맡은 범위 ${e.scope}` : ''}${e.metric?.after ? ` / 숫자 ${e.metric.label} ${e.metric.before ? `${e.metric.before} → ` : ''}${e.metric.after}` : ''}${e.evidenceUrl ? ` / 링크 ${e.evidenceUrl}` : ''}`,
    );
  }
  if (p.resumeText) lines.push(`이력서 원문:\n${p.resumeText.slice(0, 12000)}`);
  if (p.portfolioText) lines.push(`포트폴리오 원문:\n${p.portfolioText.slice(0, 12000)}`);
  return lines.join('\n');
}

export function emptyProfile(): Profile {
  return {
    name: '',
    careerStage: '',
    desiredRoles: [],
    strengths: [],
    workStyle: [],
    motivation: '',
    experiences: [],
    skills: [],
    resumeText: '',
    portfolioText: '',
    updatedAt: new Date(0).toISOString(),
  };
}

/** 이력서 초안 문장. 사용자가 쓴 사실만 짧게 옮긴다 */
export function resumeLines(p: Profile): { certs: string[]; experiences: { title: string; meta: string; bullets: string[]; link?: string }[] } {
  const items = p.resumeDraft ?? [];
  const certs = items
    .filter((i) => i.kind === 'cert')
    .map((i) => p.certifications?.find((c) => c.name === i.sourceId))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => `${c.name}${c.date ? ` (${c.date})` : ''}`);
  const experiences = items
    .filter((i) => i.kind === 'experience')
    .map((i) => p.experiences.find((e) => e.id === i.sourceId))
    .filter((e): e is Experience => !!e)
    .map((e) => ({
      title: e.title,
      meta: [e.org, e.period].filter(Boolean).join(', '),
      bullets: [e.action, e.result].filter(Boolean),
      link: e.evidenceUrl,
    }));
  return { certs, experiences };
}

export function inResume(p: Profile, kind: ResumeItem['kind'], sourceId: string): boolean {
  return !!p.resumeDraft?.some((i) => i.kind === kind && i.sourceId === sourceId);
}

export function toggleResume(p: Profile, kind: ResumeItem['kind'], sourceId: string): Profile {
  const has = inResume(p, kind, sourceId);
  const resumeDraft = has
    ? (p.resumeDraft ?? []).filter((i) => !(i.kind === kind && i.sourceId === sourceId))
    : [...(p.resumeDraft ?? []), { id: `${kind}-${sourceId}`, kind, sourceId, addedAt: new Date().toISOString() }];
  return { ...p, resumeDraft, updatedAt: new Date().toISOString() };
}
