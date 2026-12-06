import { isRubricKind, type CompanyInsight, type InterviewQuestion, type RoadmapPlan, type RubricKind } from './schemas.ts';
import type { DebriefTold } from './debriefTalk.ts';
import { trustedFeedback, type AnswerRecord, type Experience, type InterviewSession, type InterviewTarget, type MockFocus, type NextOne, type ProviderId } from './types.ts';
import { withJosa } from './jobs.ts';
import { aptitudeDrillHref, aptitudeQuestFor, kindOfWeakness } from './exams.ts';
import { countSyllables, deliveryCounts, fillersCount, paceStatusOf, TARGET_SPM, writingHabits } from './speech.ts';
import { askedSimilarity, normalizeQuestion } from './practicedMatch.ts';
import { daysUntil, localDay } from './date.ts';
import { dailyCopy, deadlineCopy, eventCopy, interviewCopy, type NotifyCopy } from './notifyCopy.ts';
import { goalLetterText, type FormRewriteDoc } from './form.ts';
import { letterQuote, nextLetterQuestion } from './letterQuestions.ts';
import type { Retro } from './retro.ts';
import type { DocReviewState } from './docReview.ts';
import type { TailoredLetter } from './tailor.ts';
import { stageReminders, type InterviewFormat, type StageCheckKind } from './stageCheck.ts';
import { deadlineTimeOf, earlyDeadline, koreanTime } from './savedDeadline.ts';
import { reviewState } from './review.ts';
import { retryDue, retryHref, shortQuestion } from './retry.ts';
import { currentTaskStep, isTaskEvent, taskReminders, type TaskCheck } from './taskCheck.ts';
import { DEFAULT_DAILY_MINUTES, livePlan, minutesLabel, todaySlot } from './questPlan.ts';

/**
 * 성장 여정의 핵심 고리: 목표 → 갭 → 퀘스트 → 경험 카드 → 면접 → 약점 지도.
 * 이 파일의 계산은 모두 결정적이며 AI 없이 동작한다(성장 지표는 측정값에서만 나온다).
 */

/** 괄호로 덧붙인 설명을 뺀다: "고객 중심(Customer First)" → "고객 중심" */
export function plainLabel(text: string): string {
  return text.replace(/\s*[(（[][^)）\]]*[)）\]]/g, '').trim() || text.trim();
}

/** 목록을 묶고 받침에 맞춰 조사를 붙인다. 괄호 설명은 빼고 붙여서 "을(를)"이 남지 않게 한다 */
export function joinWithJosa(items: string[], batchim: string, none: string): string {
  return withJosa(items.map(plainLabel).filter(Boolean).join(', '), batchim, none);
}

export type AnswerKind = 'intro30' | 'intro60' | 'intro120' | 'motivation';
export const ANSWER_KIND: Record<AnswerKind, { label: string; seconds: number; question: string }> = {
  intro30: { label: '30초 자기소개', seconds: 30, question: '30초 안에 간단히 자기소개 해 주세요.' },
  intro60: { label: '1분 자기소개', seconds: 60, question: '1분 동안 자기소개 부탁드립니다.' },
  intro120: { label: '2분 자기소개', seconds: 120, question: '2분 정도로 자기소개를 해 주세요.' },
  motivation: { label: '지원 동기', seconds: 90, question: '우리 회사에 지원하신 이유는 무엇인가요?' },
};

export type InterviewRound = '서류' | '인적성' | '1차 면접' | '2차 면접' | '임원 면접';

/** 실제 면접을 보고 와서 남기는 복기 */
export interface Debrief {
  id: string;
  date: string;
  round: InterviewRound;
  questions: { text: string; felt: 'good' | 'meh' }[];
  outcome: 'waiting' | 'pass' | 'fail';
  note: string;
  /** 합격이면서 이 공고의 마지막 전형이었는지 (임원 면접은 따로 표시하지 않아도 마지막으로 본다) */
  final?: boolean;
  /** 면접 종류 (실무진, 팀, 임원 등) */
  format?: InterviewFormat;
  /** 받은 질문과 내 답을 말로 털어놓고 받은 정리 (debriefTalk.ts) */
  told?: DebriefTold;
}

export interface Goal {
  id: string;
  company: string;
  role: string;
  postingText: string;
  extraNotes: string;
  interviewDate: string;
  /** 면접 시작 시각 HH:MM (알림 계산용) */
  interviewTime?: string;
  /** 다음 면접의 차수와 종류. 면접이 여러 번이면 하나 끝날 때마다 다음 것으로 바뀐다 */
  interviewRound?: InterviewRound;
  interviewFormat?: InterviewFormat;
  /** 면접은 잡혔는데 날짜를 아직 모른다 */
  interviewTbd?: boolean;
  /** 전형 확인 질문에 "아직이에요"라고 답하면 이날까지 다시 묻지 않는다 */
  stageSnooze?: { kind: StageCheckKind; until: string };
  /** 공고에서 골랐다면 출처, 원문 링크, 마감일 */
  posting?: {
    source: string;
    url: string;
    deadline: string | null;
    location?: string;
    /** 공고에 적힌 직무 이름 그대로 ([신입] 같은 꼬리표 포함). 같은 공고인지 가릴 때 쓴다 */
    role?: string;
    /** 공고의 경력 칸 (신입, 경력 3년 이상 등) */
    career?: string;
    /** 공고에 적힌 기술. 내 경험 카드와 이어 볼 때 쓴다 */
    skills?: string[];
  };
  createdAt: string;
  /** 보관한 시각. 보관한 목표는 목록 아래로 내리고 오늘 할 일에서 뺀다 */
  archivedAt?: string;
  research?: CompanyInsight;
  roadmap?: Roadmap;
  reverseQuestions?: { question: string; why: string; picked: boolean }[];
  /** 회사별 답변 버전 (자기소개 30초/1분/2분, 지원 동기) */
  answers?: Partial<Record<AnswerKind, { text: string; keywords: string[]; updatedAt: string }>>;
  /** 영어 자기소개 버전 (30초, 1분). 한국어 버전과 경험 카드로 만든 초안을 사용자가 확인하고 저장한 것 (english.ts) */
  englishAnswers?: Partial<Record<import('./english.ts').EnglishIntroKind, { text: string; keywords: string[]; updatedAt: string }>>;
  /** 회사가 준 양식 문항에 맞춰 다시 쓴 답 */
  formRewrite?: FormRewriteDoc;
  /** 다른 곳에서 써서 이 회사에 낸 자소서를 붙여 넣은 글. 예상 질문과 면접 평가가 이 글을 먼저 읽는다 */
  submittedLetter?: { text: string; at: string };
  /** 내가 쓴 자소서를 이 공고에 맞춰 고친 글 */
  tailored?: TailoredLetter[];
  /** 표준 이력서 줄을 이 공고에 맞춰 고친 것 (공고에 맞춰 고치기와 같은 모양, 문항은 비워 둔다). 자소서 목록에는 넣지 않는다 */
  tailoredResume?: TailoredLetter;
  /** 이 회사에 맞추기: 회사가 바라는 것과 내 스펙 견주기, 추천 할 일 (companyFit.ts). 예전 기록에는 첫 문단이 있다 */
  fit?: import('./companyFit.ts').CompanyFitDoc;
  /** 이 공고에 맞춘 포트폴리오 (portfolio.ts) */
  portfolio?: import('./portfolio.ts').PortfolioDoc;
  docFollowUps?: { sentence: string; question: string; prepare: string }[];
  /** 위 질문을 뽑을 때 AI가 함께 본 서류 완성도. 덜 채워졌으면 대화로 채우기를 권한다 */
  docReadiness?: { complete: boolean; note: string; missing: string[]; docKey: string };
  debates?: { id: string; date: string; topic: string; score: number }[];
  /** 영업 롤플레이 기록 */
  roleplays?: import('./roleplay.ts').RoleplayLog[];
  debriefs?: Debrief[];
  /** 서류를 냈는지. 공고 마감 안내는 지원하기 전까지만 한다 */
  application?: {
    status: 'applied' | 'skipped';
    at: string;
    result?: 'pass' | 'fail';
    /** 결과 연락 없이 끝났다 (result는 fail로 둔다) */
    noNews?: boolean;
    /** 이날까지 연락이 없으면 정리하기 (YYYY-MM-DD). 비우면 마감일 3주 뒤 (docWait.ts) */
    closeBy?: string;
  };
  /** 떨어진 서류 돌아보기 (docReview.ts) */
  docReview?: DocReviewState;
  /** 면접관이 찌를 곳 지도: 자소서마다 AI가 짚은 곳과 처음 센 수 (probeMap.ts) */
  probeMap?: import('./probeMap.ts').ProbeMapState;
  /** 면접 말고 다른 전형 일정 (인적성 검사, 과제 제출, 2차 면접 등) */
  schedule?: GoalEvent[];
  /** 전형이 끝나고 받은 돌아보기 리포트 */
  retro?: Retro;
  /** 다음 연습에 넣어 둔 질문: 면접에서 받았는데 연습 안 한 질문, 다른 지원에서 가져온 질문 (practicedMatch.ts) */
  queuedQuestions?: import('./practicedMatch.ts').QueuedQuestion[];
  /** 뒤에서 미리 만들어 둔 다음 모의면접 질문 (mockPrefetch.ts) */
  mockPrefetch?: import('./mockPrefetch.ts').MockPrefetchState;
}

/** 이 목표의 자소서를 한 덩어리 글로 (낸 글을 붙여 넣었으면 그 글). 자소서 예상 질문이 이력서보다 먼저 읽는다 */
export function coverLetterText(goal: Pick<Goal, 'formRewrite' | 'submittedLetter'>): string {
  return goalLetterText(goal);
}

export type GoalEventKind = '인적성 검사' | 'AI 역량검사' | '과제 제출' | '1차 면접' | '2차 면접' | '최종 면접' | '기타';
export const GOAL_EVENT_KINDS: GoalEventKind[] = ['인적성 검사', 'AI 역량검사', '과제 제출', '1차 면접', '2차 면접', '최종 면접', '기타'];
export interface GoalEvent {
  id: string;
  kind: GoalEventKind;
  /** 기타일 때 적은 이름 */
  label?: string;
  date: string;
  /** HH:MM (알림 계산용) */
  time?: string;
  /** 과제 제출만: 과제를 받은 날과 기간 중 체크포인트 (taskCheck.ts) */
  task?: TaskCheck;
}
export const eventName = (e: GoalEvent) => (e.kind === '기타' ? e.label?.trim() || '전형' : e.kind);

/** 전형 일정마다 준비할 곳 (인적성이면 모의검사, 면접이면 목표 화면) */
export function eventHref(goal: Pick<Goal, 'id'>, e: GoalEvent): string {
  if (e.kind === '인적성 검사' || e.kind === 'AI 역량검사') return '#/practice/aptitude';
  // 과제는 체크포인트가 있는 면접 보기 단계를 열어 둔다
  return e.kind === '과제 제출' ? `#/goal/${goal.id}/interview` : `#/goal/${goal.id}`;
}

/**
 * 서류 마감 안내. 공고에서 고른 목표의 마감일까지 남은 날과 그날 할 일.
 * 지원했다고 표시했거나, 면접 날짜가 잡혔거나(서류는 지났다), 마감일을 모르면 null.
 */
export function deadlineGuide(goal: Goal, today = new Date()): { daysLeft: number; title: string; detail: string } | null {
  const deadline = goal.posting?.deadline;
  if (!deadline || goal.application || goal.interviewDate) return null;
  const left = daysUntil(deadline, today);
  // 공고에 밤 12시가 아닌 마감 시각이 있으면 오늘과 내일 안내에 넣는다 (savedDeadline.ts)
  const time = deadlineTimeOf({ deadline, postingText: goal.postingText });
  const at = earlyDeadline(time) ? `${koreanTime(time)} ` : '';
  if (left < 0) return { daysLeft: left, title: `${goal.company} 서류 마감이 지났어요`, detail: '지원했나요? 표시해 두면 다음 할 일을 알려 드려요.' };
  if (left === 0) return { daysLeft: 0, title: `오늘 ${at}${goal.company} 서류 마감`, detail: at ? `밤 12시가 아니라 ${at.trim()}에 닫혀요. 냈다면 지원했다고 표시해 주세요.` : '마감 시각 전에 제출하고, 냈다면 지원했다고 표시해 주세요.' };
  if (left <= 2) return { daysLeft: left, title: `서류 마감 D-${left} 제출 마무리`, detail: `${goal.company} 자소서를 마지막으로 읽고 미리 제출해 두세요. 마감 날은 접속이 몰려요.` };
  if (left <= 7) return { daysLeft: left, title: `서류 마감 D-${left} 자소서 다듬기`, detail: `${goal.company} 공고의 자격요건에 맞춰 자소서와 이력서를 다듬어요.` };
  return { daysLeft: left, title: `서류 마감 D-${left}`, detail: '마감 전에 자소서를 이 공고에 맞춰 다듬어 두세요.' };
}

export interface EveCard {
  traits: string[];
  stories: { title: string; keywords: string[] }[];
  expected: string[];
  watchOuts: string[];
  reverse: string[];
}

/**
 * 면접 전날 핵심 카드. 이미 쌓인 데이터만 다시 묶는다(AI 호출 없음).
 * 대본이 아니라 키워드 중심으로 만든다.
 */
export function buildEveCard(goal: Goal, cards: Experience[], sessions: InterviewSession[], weakness: WeaknessMap): EveCard {
  const traits = (goal.research?.talentTraits ?? []).filter((t) => t.verified).map((t) => t.trait);
  const fallbackTraits = (goal.research?.talentTraits ?? []).map((t) => t.trait);
  // 공고 요건에 연결된 카드를 먼저, 그다음 결과가 있는 카드
  const linked = new Set((goal.roadmap?.gaps ?? []).flatMap((g) => g.cardIds));
  const ranked = [...cards].sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)) || Number(!!b.result) - Number(!!a.result));
  const keywordsOf = (c: Experience) =>
    [c.situation, c.action, c.result]
      .filter(Boolean)
      .map((t) => t.split(/[,.]/)[0].trim().slice(0, 24))
      .filter(Boolean);
  const stories = ranked.slice(0, 3).map((c) => ({ title: c.title, keywords: keywordsOf(c) }));
  // 다른 지원에서 가져온 질문도 실제로 받은 질문이라 이 목표의 복기 질문 다음에 둔다
  const fromDebrief = [...(goal.debriefs ?? []).flatMap((d) => d.questions.map((q) => q.text)), ...(goal.queuedQuestions ?? []).map((q) => q.text)];
  const fromPractice = goalSessions(sessions, goal.id).flatMap((s) => s.questions.filter((q) => q.category !== 'intro').map((q) => q.text));
  const fromResearch = (goal.research?.pastQuestions ?? []).map((q) => q.question);
  const expected = Array.from(new Set([...fromDebrief, ...fromResearch, ...fromPractice].map((t) => t.trim()).filter(Boolean))).slice(0, 5);
  const watchOuts = topWeaknesses(speakingWeakness(weakness), 3).map((w) => practiceQuestFor(w).why);
  const reverse = (goal.reverseQuestions ?? []).filter((r) => r.picked).map((r) => r.question);
  return { traits: traits.length ? traits : fallbackTraits.slice(0, 3), stories, expected, watchOuts, reverse };
}

/** 복기에서 아쉬웠던 질문을 다시 연습할 질문 목록으로 만든다 */
export function debriefPracticeQuestions(goal: Goal): InterviewQuestion[] {
  const qs = (goal.debriefs ?? []).flatMap((d) => d.questions.filter((q) => q.felt === 'meh').map((q) => ({ text: q.text, round: d.round })));
  return qs.slice(0, 8).map((q, i) => ({
    id: `d${i + 1}`,
    text: q.text,
    category: 'past',
    intent: `${q.round}에서 실제로 받은 질문을 다시 답해 보기`,
    traitsProbed: [],
    timeLimitSec: 90,
    fromPastQuestion: true,
    basis: '지난 면접에서 실제로 받은 질문이에요',
    askedBy: null,
  }));
}

export type QuestTier = 'required' | 'recommended';
export type QuestCategory = 'cert' | 'study' | 'portfolio' | 'practice' | 'experience';

export const QUEST_CATEGORY_LABEL: Record<QuestCategory, string> = {
  cert: '자격증',
  study: '공부',
  portfolio: '포트폴리오',
  practice: '면접 연습',
  experience: '경험 쌓기',
};

/** 퀘스트 종류별로 내는 결과물. 앱은 진위를 확인하지 않고 "내가 제출한 것"으로만 다룬다 */
export type QuestSubmission =
  | { kind: 'cert'; name: string; date: string }
  | { kind: 'portfolio'; url: string; summary: string; role: string; period: string }
  | { kind: 'experience'; text: string; url: string }
  | { kind: 'study'; learned: string; url: string }
  | { kind: 'practice'; sessionId: string };

export interface Quest {
  id: string;
  goalId: string;
  title: string;
  why: string;
  /** 무엇을 내면 끝인지 */
  doneWhen: string;
  submission?: QuestSubmission;
  /** 가장 도움이 되는 전형 단계 */
  round?: '서류' | '인적성' | '면접';
  tier: QuestTier;
  category: QuestCategory;
  target: string;
  sourceQuote: string | null;
  links: { title: string; url: string }[];
  effort: string;
  status: 'suggested' | 'accepted' | 'done' | 'dropped';
  createdAt: string;
  doneAt?: string;
  result?: string;
  cardId?: string;
  /** 약점 지도에서 나온 연습 퀘스트 */
  weaknessKey?: string;
  /** 공고 요건과 이어진 표준 이력서 빈칸을 채우는 과제 (docNudge.ts). 칸이 채워지면 끝난다 */
  resumeBlank?: ResumeBlank;
  /** 남은 일정에 맞춘 계획에서 받은 시작일과 끝날 YYYY-MM-DD (questPlan.ts). 화면에서는 오늘부터 다시 놓는다 */
  plannedFor?: string;
  plannedUntil?: string;
  /** 계획에 맞춰 개수를 줄였으면 원래 제목 */
  trimmedFrom?: string;
  /** 어디서 담았는지. fit: 이 회사에 맞추기에서 고른 할 일 (companyFit.ts) */
  from?: 'fit';
}

export type ResumeBlank = 'skills' | 'education';

export interface GapItem {
  target: string;
  /** 공고 해독: 이 요건이 실제로 원하는 것 */
  meaning: string;
  kind: 'requirement' | 'trait';
  tier: QuestTier;
  sourceQuote: string | null;
  coverage: 'covered' | 'weak' | 'none';
  cardIds: string[];
  comment: string;
}

export interface Roadmap {
  createdAt: string;
  gaps: GapItem[];
}

const norm = (s: string) => s.replace(/[\s·•\-–—*()[\]"'“”‘’.,:;!?/]+/g, '').toLowerCase();

/**
 * 공고 원문에 실제로 있는 문장인지 확인. 필수 라벨은 이 검사를 통과한 경우에만 붙는다.
 * (줄바꿈·기호 차이는 무시하고, 12자 이상 구간이 원문에 포함되는지 본다)
 */
export function quoteInPosting(quote: string | null | undefined, posting: string): boolean {
  if (!quote || !posting) return false;
  const q = norm(quote);
  const p = norm(posting);
  if (q.length < 6) return false;
  if (p.includes(q)) return true;
  // 앞뒤가 조금 다른 인용(요약 섞임)은 가운데 핵심 구간으로 확인
  if (q.length >= 16) {
    const mid = q.slice(Math.floor(q.length * 0.2), Math.ceil(q.length * 0.8));
    return mid.length >= 12 && p.includes(mid);
  }
  return false;
}

// 공고 원문에서 구역을 나누는 머리글. 짧은 줄에서만 찾는다
const PREFERRED_HEAD = /우대|선호|가점|가산점|더\s*좋|이런\s*(경험|분)이?\s*(있다면|이라면|면)|있으면\s*좋|preferred|nice\s*to\s*have|bonus\s*points|\bplus\b/i;
// "필수"만 있는 줄은 "상주 근무 필수"처럼 요건 문장일 수 있어 머리글 맨 앞에 올 때만 본다
const REQUIRED_HEAD =
  /자격\s*(요건|사항|조건|기준)|지원\s*(자격|요건)|응시\s*자격|^필수|필수\s*(요건|사항|조건|역량|자격)|(필요|요구)\s*(역량|자격|경험|조건|사항|기술|스킬)|이런\s*분을\s*찾|requirements?|qualifications?|must\s*have|who\s*you\s*are|what\s*we('|’)?re\s*looking\s*for/i;
// 요건이 아닌 구역(하는 일, 회사·조직 소개, 회사가 주는 경험, 절차, 조건, 혜택 등). 이 머리글 아래 문장은 필수가 아니다
const OTHER_HEAD =
  /주요\s*업무|담당\s*업무|업무\s*(내용|소개)|이런\s*일을|하는\s*일|합류하면|채용\s*(절차|과정|전형)|전형\s*(절차|과정|방법)|근무\s*(조건|형태|지|지역|환경|시간|장소|요일)|복리\s*후생|복지|혜택|급여|연봉|처우|단가|모집\s*(부문|분야|인원|직무)|제출\s*서류|접수\s*(방법|기간)|지원\s*방법|기타\s*(사항|안내)?|유의\s*사항|참고\s*사항|안내\s*사항|(회사|팀|조직)\s*(소개|문화)|일하는\s*방식|잘\s*맞아요|드리는\s*(말씀|글)|당부|성장을?\s*경험|경험할\s*수\s*있|responsibilities|what\s*you('|’)?ll\s*do|benefits|perks|hiring\s*process|interview\s*process|about\s*(us|the\s*team)|why\s*join/i;

export type PostingSection = 'required' | 'preferred' | 'other';

function headingKind(line: string): PostingSection | null {
  const t = line.trim();
  // 목록 줄("- ...", "ㆍ...")은 머리글이 아니다. 머리글은 짧고 문장 끝맺음이 없다
  if (!t || /^([-•·ㆍ∘◦▪*]|&bull;)|^\d+[.)]\s/.test(t) || t.length > 24) return null;
  const head = t.replace(/^[\[【<(■□▶▣◆◇●○#※\s]+|[\]】>):：※\s]+$/g, '').replace(/^\d{1,2}\.?\s*/, '');
  if (PREFERRED_HEAD.test(head)) return 'preferred';
  if (REQUIRED_HEAD.test(head)) return 'required';
  // 다른 구역 머리글은 괄호로 감쌌거나 콜론으로 끝나거나 짧은 제목일 때만 인정한다(요건 문장 오인 방지).
  // 잘못 인정해도 필수가 권장으로 내려갈 뿐이라 넉넉하게 본다
  const marked = /^[\[【<■□▶▣◆◇●○#※]/.test(t) || /[:：]$/.test(t) || head.length <= 8;
  const shortTitle = head.length <= 16 && !/[.!?。]$|(분|자|것)$/.test(head);
  if ((marked || shortTitle) && OTHER_HEAD.test(head)) return 'other';
  return null;
}

/** "개발 및 운영( 1명 )"처럼 모집 인원만 적은 줄. 요건으로 보지 않는다 */
const HEADCOUNT = /[(（]\s*(\d+|[0O○]+|약간)\s*명\s*[)）]|^\s*[(（]?\s*\d+\s*명\s*[)）]?\s*$|\d+\s*명\s*(모집|채용|선발)/;
export function isHeadcountLine(text: string | null | undefined): boolean {
  return !!text && HEADCOUNT.test(text);
}

/**
 * 인용이 공고의 어느 구역에 있는지. 인용 위치 앞에서 가장 가까운 머리글 줄로 판단한다.
 * 원문에서 인용을 못 찾거나 앞에 머리글이 없으면 null.
 */
export function postingSectionOf(quote: string | null | undefined, posting: string): PostingSection | null {
  if (!quote || !posting) return null;
  const q = norm(quote);
  if (q.length < 6) return null;
  // 줄마다 이어 붙인 원문에서의 시작 위치와, 그 줄이 속한 구역
  const rows: { start: number; section: PostingSection | null }[] = [];
  let section: PostingSection | null = null;
  let flat = '';
  for (const line of posting.split(/\r?\n/)) {
    section = headingKind(line) ?? section;
    rows.push({ start: flat.length, section });
    flat += norm(line);
  }
  let at = flat.indexOf(q);
  if (at < 0 && q.length >= 16) at = flat.indexOf(q.slice(Math.floor(q.length * 0.2), Math.ceil(q.length * 0.8)));
  if (at < 0) return null;
  let found: PostingSection | null = null;
  for (const r of rows) if (r.start <= at) found = r.section;
  return found;
}

// 자격요건 구역 안에 섞여 있는 우대 문장("~ 소지자 우대")과 지원 방법 안내("모집분야 중 1개를 선택하여 지원")
const PREFERRED_INLINE = /우대|선호|가점|가산점|preferred|nice\s*to\s*have|is\s*a\s*plus/i;
const HOW_TO_APPLY = /중복\s*지원|선택하여\s*지원|지원\s*(방법|기간)|접수\s*(방법|기간)/;
// 머리글 없이 줄글로 쓴 공고에서 요건을 밝힌 문장 ("지원 자격은 ~", "~ 경험이 요구된다")
const REQUIRED_INLINE = /지원\s*자격|자격\s*요건|응시\s*자격|필수\s*(요건|조건|자격)|요구된다|요구됩니다/;

/** 인용이 들어 있는 문장. 줄글 공고에서 문장 단위로 단서를 볼 때 쓴다 */
function sentenceOf(quote: string, posting: string): string | null {
  const q = norm(quote);
  const mid = q.length >= 16 ? q.slice(Math.floor(q.length * 0.2), Math.ceil(q.length * 0.8)) : q;
  return posting.split(/\n|(?<=[.。!?])\s+/).find((s) => norm(s).includes(q) || norm(s).includes(mid)) ?? null;
}

/**
 * 공고 자격요건 구역에 있는 인용만 필수로 본다. 모집 인원 줄, 우대 문장, 지원 방법 안내는 요건이 아니다.
 * 머리글이 없는 줄글 공고는 "지원 자격은 ~"처럼 요건이라고 밝힌 문장만 필수로 본다.
 */
function tierOf(quote: string | null | undefined, posting: string): { verified: boolean; tier: QuestTier } {
  const verified = quoteInPosting(quote, posting);
  // 괄호 속 덧붙임("학사 이상 (관련 전공 우대)")은 우대 문장으로 보지 않는다
  const bare = (quote ?? '').replace(/[(（][^)）]*[)）]/g, '');
  if (!verified || !quote || isHeadcountLine(quote) || PREFERRED_INLINE.test(bare) || HOW_TO_APPLY.test(quote)) return { verified, tier: 'recommended' };
  const section = postingSectionOf(quote, posting);
  if (section) return { verified, tier: section === 'required' ? 'required' : 'recommended' };
  const sentence = sentenceOf(quote, posting);
  const inline = !!sentence && REQUIRED_INLINE.test(sentence) && !PREFERRED_INLINE.test(sentence);
  return { verified, tier: inline ? 'required' : 'recommended' };
}

const CERT_ASKED = /자격|면허|기사|기능사|어학|성적|점수|TOEIC|TEPS|TOEFL|OPIc|certif|licen/i;

/** AI 로드맵 결과를 저장 형태로 바꾸며 필수/권장 라벨과 카드 연결을 검증한다 */
export function finalizeRoadmap(
  plan: RoadmapPlan,
  goal: Pick<Goal, 'id' | 'postingText'>,
  cards: Experience[],
  makeId: () => string,
  now = new Date().toISOString(),
): { roadmap: Roadmap; quests: Quest[] } {
  const reqTier = new Map<string, { tier: QuestTier; quote: string | null; kind: 'requirement' | 'trait' }>();
  // 모집 인원 줄("개발 및 운영( 1명 )")을 요건으로 뽑았으면 뺀다
  const requirements = plan.requirements.filter((r) => !isHeadcountLine(r.sourceQuote) && !isHeadcountLine(r.text));
  for (const r of requirements) {
    const { verified, tier } = tierOf(r.sourceQuote, goal.postingText);
    reqTier.set(r.text, { tier, quote: verified ? r.sourceQuote : null, kind: r.kind });
  }
  const byTitle = new Map(cards.map((c) => [norm(c.title), c.id]));
  const gaps: GapItem[] = requirements.map((r) => {
    const g = plan.gaps.find((x) => x.target === r.text);
    const meta = reqTier.get(r.text)!;
    const cardIds = (g?.cardTitles ?? []).map((t) => byTitle.get(norm(t))).filter((x): x is string => !!x);
    // 카드가 하나도 연결되지 않았는데 covered라고 하면 weak로 낮춘다
    const coverage = g ? (g.coverage === 'covered' && cardIds.length === 0 ? 'weak' : g.coverage) : 'none';
    return { target: r.text, meaning: r.meaning ?? '', kind: meta.kind, tier: meta.tier, sourceQuote: meta.quote, coverage, cardIds, comment: g?.comment ?? '' };
  });
  const requiredGaps = gaps.filter((g) => g.tier === 'required');
  const quests: Quest[] = plan.quests.map((q) => {
    const { verified, tier: quoteTier } = tierOf(q.sourceQuote, goal.postingText);
    // 과제의 필수는 "필수 요건을 직접 채우는 과제"일 때만: 필수 빈 곳을 겨냥하고, 연습(답변 녹음 등)이 아닐 때.
    // 연습 과제가 자격요건 문장을 인용했다고 "공고가 녹음 연습을 요구한다"처럼 보이지 않게
    const fillsRequired = requiredGaps.some((g) => norm(g.target) === norm(q.target ?? '') || (!!g.sourceQuote && verified && norm(g.sourceQuote) === norm(q.sourceQuote ?? '')));
    // 자격증 과제는 공고가 자격증이나 면허, 어학 점수를 요구할 때만 필수 ("SQL 능력" 요건에 SQLD를 권하는 것은 권장)
    const certAsked = q.category !== 'cert' || CERT_ASKED.test(q.sourceQuote ?? '');
    const tier: QuestTier = quoteTier === 'required' && fillsRequired && certAsked && q.category !== 'practice' ? 'required' : 'recommended';
    return {
      id: makeId(),
      goalId: goal.id,
      title: q.title,
      why: q.why,
      doneWhen: q.doneWhen,
      round: q.round,
      tier,
      category: q.category,
      target: q.target,
      sourceQuote: verified ? q.sourceQuote : null,
      links: q.links.filter((l) => /^https?:\/\//.test(l.url)).slice(0, 2),
      effort: q.effort,
      status: 'suggested',
      createdAt: now,
    };
  });
  quests.sort((a, b) => (a.tier === b.tier ? 0 : a.tier === 'required' ? -1 : 1));
  return { roadmap: { createdAt: now, gaps }, quests };
}

/** 과제가 겨냥한 빈 곳인지. 요건 이름이 조금 달라도 공고 인용이 같으면 같은 곳으로 본다 */
function questHitsGap(g: GapItem, quest: Quest): boolean {
  if (norm(g.target) === norm(quest.target ?? '')) return true;
  if (g.sourceQuote && quest.sourceQuote && norm(g.sourceQuote) === norm(quest.sourceQuote)) return true;
  return false;
}

/**
 * 제출 결과를 공고 해독 갭에 반영한다. 자격증, 결과물, 경험 카드가 생긴 과제는 채움,
 * 배운 것 정리처럼 보여 줄 결과가 없으면 조금 약함까지 올린다.
 */
export function applyQuestToGaps(roadmap: Roadmap, quest: Quest, card?: Experience): Roadmap {
  const hits = roadmap.gaps.filter((g) => questHitsGap(g, quest));
  // 겨냥한 곳을 못 찾으면 그대로 둔다
  if (!hits.length) return roadmap;
  const kind = quest.submission?.kind;
  const strong = !!card || kind === 'cert' || kind === 'portfolio' || kind === 'experience';
  return {
    ...roadmap,
    gaps: roadmap.gaps.map((g) => {
      if (!hits.includes(g)) return g;
      const cardIds = card && !g.cardIds.includes(card.id) ? [...g.cardIds, card.id] : g.cardIds;
      const coverage = strong ? 'covered' : g.coverage === 'none' ? 'weak' : g.coverage;
      return { ...g, cardIds, coverage };
    }),
  };
}

/** 갭 반영 전후로 무엇이 달라졌는지. 화면에 "채운 곳이 1개 늘었어요"를 보여 줄 때 쓴다 */
export function gapChange(before: Roadmap, after: Roadmap): { covered: number; improved: number } {
  const covered = (r: Roadmap) => r.gaps.filter((g) => g.coverage === 'covered').length;
  const rank = { none: 0, weak: 1, covered: 2 } as const;
  const improved = after.gaps.filter((g, i) => before.gaps[i] && rank[g.coverage] > rank[before.gaps[i].coverage]).length;
  return { covered: covered(after) - covered(before), improved };
}

// ───────── 약점 지도 ─────────

export interface WeaknessItem {
  key: string;
  kind: 'speech' | 'trait' | 'content' | 'consistency' | 'aptitude';
  label: string;
  /** 최근 관측에서 문제가 있었던 비율 0~100 (본 수를 따지지 않은 단순 비율). 순위와 화면 표시는 weaknessStanding의 score로 본다 */
  severity: number;
  hits: number;
  seen: number;
  lastSeen: string;
  /**
   * 최근 관측. q는 관측한 질문(정리한 글), retry는 같은 질문을 같은 날 30분 안에 다시 답한 관측이라 심한 정도에 넣지 않았다는 표시.
   * 예전 기록에는 q, retry가 없다
   */
  history: { at: string; hit: boolean; q?: string; retry?: boolean }[];
}

export type WeaknessMap = Record<string, WeaknessItem>;

interface Observation {
  key: string;
  kind: WeaknessItem['kind'];
  label: string;
  hit: boolean;
  /** 관측한 질문 (같은 질문을 곧바로 다시 답했는지 볼 때) */
  q?: string;
}

/** 서버가 평가와 함께 준 채점표 종류 (예전 평가에는 없다) */
export function rubricKindOf(a: Pick<AnswerRecord, 'feedback'>): RubricKind | undefined {
  const k = (a.feedback as { rubricKind?: unknown } | undefined)?.rubricKind;
  return isRubricKind(k) ? k : undefined;
}

/** 상황 판단 질문에서 쌓는 약점. 이 약점으로 만드는 연습 질문도 상황 판단 질문이다 */
const SITUATION_WEAKNESS = new Set(['content:criteria', 'content:risk']);

/** 답변 하나에서 약점 관측값을 뽑는다. 문제 없음(hit=false)도 기록해야 개선이 반영된다 */
export function observeAnswer(a: AnswerRecord): Observation[] {
  const m = a.metrics;
  // 글로 답한 문항은 시간과 끊김을 재지 않는다. 글에서도 보이는 군말, 흐린 말끝, 결과 문장은 본다
  const written = a.typed ? writingHabits(a.transcript) : null;
  const obs: Observation[] = written
    ? [
        { key: 'writing:filler', kind: 'speech', label: '글에도 보이는 "음", "뭐랄까" 같은 군말', hit: written.fillerTotal >= 2 },
        { key: 'speech:hedge', kind: 'speech', label: '"~것 같습니다" 같은 흐린 말끝', hit: written.hedgeCount >= 2 },
      ]
    : // 거의 받아 적히지 않은 답변과 영어 답변은 말하기 약점을 판단하지 않는다 (약점 지도의 말버릇, 말속도는 한국어 답으로 잰다)
      m.measured === false || m.lang === 'en'
      ? []
      : [
          // 말버릇과 되풀이는 말한 그대로 받아 적었을 때만 본다 (브라우저 받아쓰기는 지워 버린다)
          ...(m.wordsMeasured === false
            ? []
            : [
                { key: 'speech:filler', kind: 'speech', label: '"음", "어" 같은 말버릇', hit: m.fillerPerMin >= 3 } as Observation,
                { key: 'speech:stutter', kind: 'speech', label: '말이 막혀 되풀이하거나 고쳐 말함', hit: m.repetitions.length >= 2 } as Observation,
              ]),
          { key: 'speech:overtime', kind: 'speech', label: '답변 시간 초과', hit: m.timeStatus === 'over' },
          { key: 'speech:short', kind: 'speech', label: '너무 짧은 답변', hit: m.timeStatus === 'too-short' },
          { key: 'speech:pause', kind: 'speech', label: '말이 길게 끊김', hit: m.longPauses > 0 },
          { key: 'speech:hedge', kind: 'speech', label: '"~것 같습니다" 같은 흐린 말끝', hit: m.hedgeCount >= 2 },
          // 1분에 세 번 넘게 짧게 머뭇거리면
          { key: 'speech:hesitate', kind: 'speech', label: '말하다 자주 머뭇거림', hit: (m.shortPauses ?? 0) / Math.max(m.durationSec / 60, 1 / 6) >= 3 },
        ];
  // "이 평가 틀렸어요"를 누른 평가에서 나온 약점은 넣지 않는다 (말하기 지표처럼 앱이 잰 것은 그대로 본다)
  const fb = trustedFeedback(a);
  // 기술 질문(내 코드 질문 포함)은 경험 이야기가 아니라 인재상은 보지 않는다
  const story = a.question?.category !== 'technical';
  // 결과와 내가 한 행동은 경험 질문에서만 본다. 지원 동기나 자기소개, 회사 문화 질문에는 "결과"가 없어도 된다 (종류를 모르면 예전처럼 본다)
  // 상황 판단 질문(임원면접 사업 질문, PT 주제)은 겪은 일을 묻지 않으니 결과, 행동 대신 판단 기준과 위험, 대안을 본다.
  // 서버가 매긴 채점표 종류(rubricKind)를 먼저 따른다. 상황 질문의 꼬리질문도 상황 판단 채점표다
  const cat = a.question?.category;
  const kind = rubricKindOf(a);
  const situation = kind ? kind === 'situation' : cat === 'situation';
  const starStory = !situation && (!cat || cat === 'experience' || cat === 'situation');
  // 평가를 받지 못한 글 답변도 결과 문장이 있는지는 글에서 바로 본다 (틀렸다고 표시한 평가도 평가가 없는 것으로 본다)
  if (!fb && written && starStory) obs.push({ key: 'content:result', kind: 'content', label: '결과를 말하지 않음', hit: !written.hasResult });
  if (fb) {
    if (starStory) {
      obs.push({ key: 'content:result', kind: 'content', label: '결과를 말하지 않음', hit: !fb.structure.hasResult });
      obs.push({ key: 'content:action', kind: 'content', label: '내가 한 행동이 드러나지 않음', hit: !fb.structure.hasAction });
    }
    // 상황 판단 채점표의 reasoning은 판단 기준, result는 위험과 대안 (apps/server/src/postprocess.ts RUBRIC.situation). 채점표가 없으면 보지 않는다
    if (situation && fb.contentRubric) {
      obs.push({ key: 'content:criteria', kind: 'content', label: '무엇을 보고 정하는지 말하지 않음', hit: fb.contentRubric.reasoning <= 1 });
      obs.push({ key: 'content:risk', kind: 'content', label: '위험과 대안을 짚지 않음', hit: fb.contentRubric.result <= 1 });
    }
    obs.push({ key: 'consistency', kind: 'consistency', label: '서류와 다른 답변', hit: fb.consistencyIssues.length > 0 });
    if (story) for (const t of fb.traitFit) {
      obs.push({ key: `trait:${t.trait}`, kind: 'trait', label: `${t.trait} 보여주기`, hit: t.level === 'missing' || t.level === 'conflict' });
    }
  }
  return obs;
}

const WINDOW = 8;
/** 같은 질문을 이 시간 안에(같은 날) 다시 답한 관측은 심한 정도를 바꾸지 않는다. 보고서에서 바로 다시 답하기로 약점이 줄지 않게 */
export const RETRY_WINDOW_MS = 30 * 60 * 1000;

/** 약점 지도에서 같은 질문인지 볼 때 쓰는 글 */
function questionKeyOf(a: AnswerRecord): string | undefined {
  const t = a.question?.text;
  return t ? normalizeQuestion(t).replace(/\s/g, '') || undefined : undefined;
}

export function updateWeaknessMap(map: WeaknessMap, answers: AnswerRecord[], at = new Date().toISOString()): WeaknessMap {
  return applyObservations(
    map,
    answers.flatMap((a) => {
      const q = questionKeyOf(a);
      return observeAnswer(a).map((o) => (q ? { ...o, q } : o));
    }),
    at,
  );
}

/** 최근 관측으로 매긴 심한 정도. 곧바로 다시 답한 관측(retry)은 넣지 않는다 */
function severityOf(history: WeaknessItem['history']): number {
  const counted = history.filter((h) => !h.retry);
  return counted.length ? Math.round((counted.filter((h) => h.hit).length / counted.length) * 100) : 0;
}

/** 다시 답한 관측을 빼고 최근 WINDOW개를 남긴다. 다시 답한 관측은 그 사이에 있는 것만 둔다 */
function trimHistory(history: WeaknessItem['history']): WeaknessItem['history'] {
  let counted = 0;
  let from = history.length;
  while (from > 0 && counted < WINDOW) {
    from -= 1;
    if (!history[from].retry) counted += 1;
  }
  return history.slice(from).slice(-WINDOW * 2);
}

/** 같은 질문을 같은 날 30분 안에 다시 답한 관측인지 */
function isQuickRetry(history: WeaknessItem['history'], q: string | undefined, at: string): boolean {
  if (!q) return false;
  const prev = [...history].reverse().find((h) => h.q === q);
  if (!prev) return false;
  const gap = Date.parse(at) - Date.parse(prev.at);
  return gap >= 0 && gap <= RETRY_WINDOW_MS && localDay(prev.at) === localDay(at);
}

/** 점수 변화가 볼 만한 차이인지. |차이|가 8점 미만이면 null (화면에서 "+3점" 같은 들쭉날쭉한 차이를 숨길 때) */
export const MEANINGFUL_SCORE_DELTA = 8;
export function meaningfulScoreChange(prev: number | null | undefined, next: number | null | undefined): number | null {
  if (typeof prev !== 'number' || typeof next !== 'number' || !Number.isFinite(prev) || !Number.isFinite(next)) return null;
  const d = Math.round(next - prev);
  return Math.abs(d) < MEANINGFUL_SCORE_DELTA ? null : d;
}

/**
 * "이 평가 틀렸어요": 그 평가 때문에 약점 지도에 들어간 표시를 거둔다.
 * 평가가 있을 때와 없을 때의 관측을 견주어, 평가 때문에 생긴 문제 표시만 가장 최근 것부터 하나씩 지운다
 */
export function retractFeedback(map: WeaknessMap, a: AnswerRecord): WeaknessMap {
  if (!a.feedback) return map;
  const withFb = observeAnswer({ ...a, feedbackDisputed: undefined });
  const without = observeAnswer({ ...a, feedbackDisputed: a.feedbackDisputed ?? 'x' });
  const fromFb = withFb.filter((o) => o.hit && !without.some((w) => w.key === o.key && w.hit));
  if (!fromFb.length) return map;
  const next: WeaknessMap = { ...map };
  for (const o of fromFb) {
    const prev = next[o.key];
    if (!prev) continue;
    const i = prev.history.map((h) => h.hit).lastIndexOf(true);
    if (i < 0) continue;
    const history = prev.history.filter((_, k) => k !== i);
    next[o.key] = {
      ...prev,
      history,
      hits: Math.max(0, prev.hits - 1),
      seen: Math.max(0, prev.seen - 1),
      severity: severityOf(history),
    };
  }
  return next;
}

/**
 * 평가 없이 약점 지도에 넣었던 답에 평가가 늦게 왔을 때: 평가가 있어야 생기는 관측만 더한다 (말하기 관측은 이미 들어가 있다)
 */
export function addFeedbackToWeakness(map: WeaknessMap, a: AnswerRecord, at = new Date().toISOString()): WeaknessMap {
  if (!a.feedback || a.feedbackDisputed) return map;
  const q = questionKeyOf(a);
  const without = observeAnswer({ ...a, feedback: undefined });
  const only = observeAnswer(a).filter((o) => !without.some((w) => w.key === o.key));
  return only.length ? applyObservations(map, only.map((o) => (q ? { ...o, q } : o)), at) : map;
}

/** 듣기 편한 말속도 칸 (speech.ts TARGET_SPM과 같다: 1분에 260~360음절). 예전 이름이라 남겨 둔다 */
export const PACE_RANGE = { min: TARGET_SPM.low, max: TARGET_SPM.high } as const;

/**
 * 말속도 훈련 한 번의 결과를 약점 지도에 넣는다. 모의면접과 같은 판정(paceStatusOf: 230 미만 느림, 400 넘으면 빠름)으로 본다
 */
export function updateWeaknessFromPace(map: WeaknessMap, syllablesPerMin: number, at = new Date().toISOString()): WeaknessMap {
  const hit = paceStatusOf(syllablesPerMin) !== 'ok';
  return applyObservations(map, [{ key: 'speech:pace', kind: 'speech', label: '말이 너무 빠르거나 느림', hit }], at);
}

function applyObservations(map: WeaknessMap, observations: Observation[], at: string): WeaknessMap {
  const next: WeaknessMap = { ...map };
  for (const o of observations) {
    const prev = next[o.key] ?? { key: o.key, kind: o.kind, label: o.label, severity: 0, hits: 0, seen: 0, lastSeen: at, history: [] };
    // 같은 질문을 곧바로 다시 답한 관측은 남기되 심한 정도에는 넣지 않는다
    const retry = isQuickRetry(prev.history, o.q, at);
    const entry: WeaknessItem['history'][number] = { at, hit: o.hit, ...(o.q ? { q: o.q } : {}), ...(retry ? { retry: true } : {}) };
    const history = trimHistory([...prev.history, entry]);
    next[o.key] = {
      ...prev,
      label: o.label,
      hits: prev.hits + (o.hit ? 1 : 0),
      seen: prev.seen + 1,
      lastSeen: o.hit ? at : prev.lastSeen,
      history,
      severity: severityOf(history),
    };
  }
  return next;
}

/** 면접 답변에서 나온 약점만 (인적성 유형 약점은 뺀다) */
export function speakingWeakness(map: WeaknessMap): WeaknessMap {
  return Object.fromEntries(Object.entries(map).filter(([, w]) => w.kind !== 'aptitude'));
}

/** 이만큼은 봐야 약점이라고 말한다. 한두 번 걸린 것으로 상위 약점이나 질문 만들기에 넣지 않는다 */
export const MIN_WEAKNESS_SEEN = 3;
/** Wilson 점수 구간의 z (한쪽 약 84%). 본 수가 적을수록 아래 끝이 낮아진다 */
export const WILSON_Z = 1;
/** 상위 약점으로 올리는 점수와 "자주 나와요"로 보여 주는 점수 (weaknessStanding의 score) */
export const WEAKNESS_TOP_AT = 34;
export const WEAKNESS_OFTEN_AT = 67;

/**
 * 걸린 비율의 Wilson 점수 구간 아래 끝 (0~1). 1번 중 1번(100%)처럼 본 수가 적으면 낮게 잡힌다.
 * lower = (p + z²/2n - z·√(p(1-p)/n + z²/4n²)) / (1 + z²/n)
 */
export function wilsonLower(hits: number, n: number, z = WILSON_Z): number {
  if (!(n > 0)) return 0;
  const p = Math.min(1, Math.max(0, hits / n));
  const z2 = z * z;
  const center = p + z2 / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return Math.max(0, (center - margin) / (1 + z2 / n));
}

/**
 * 약점 하나를 얼마나 믿고 말할 수 있는지. 최근 관측(곧바로 다시 답한 관측은 빼고)으로 센다.
 * - score: 걸린 비율의 Wilson 아래 끝 0~100. 상위 약점과 화면의 "자주 나와요"는 이 값으로 본다
 * - settled: MIN_WEAKNESS_SEEN번 넘게 봤는지. 아니면 화면에 "아직 더 봐야 해요"로 따로 둔다
 * 예전 기록처럼 history가 비어 있으면 hits, seen으로 센다
 */
export function weaknessStanding(w: Pick<WeaknessItem, 'history' | 'hits' | 'seen'>): { seen: number; hits: number; score: number; settled: boolean } {
  const counted = (w.history ?? []).filter((h) => !h.retry);
  const seen = counted.length ? counted.length : Math.max(0, w.seen || 0);
  const hits = counted.length ? counted.filter((h) => h.hit).length : Math.min(seen, Math.max(0, w.hits || 0));
  return { seen, hits, score: Math.round(wilsonLower(hits, seen) * 100), settled: seen >= MIN_WEAKNESS_SEEN };
}

/** 상위 약점: MIN_WEAKNESS_SEEN번 넘게 봤고 Wilson 아래 끝이 WEAKNESS_TOP_AT 이상인 것만, 점수 높은 순 */
export function topWeaknesses(map: WeaknessMap, n = 5): WeaknessItem[] {
  return Object.values(map)
    .map((w) => ({ w, s: weaknessStanding(w) }))
    .filter(({ w, s }) => w.hits > 0 && s.settled && s.score >= WEAKNESS_TOP_AT)
    .sort((a, b) => b.s.score - a.s.score || b.w.hits - a.w.hits)
    .map(({ w }) => w)
    .slice(0, n);
}

/**
 * 목표 없이 담은 연습 과제의 goalId. 연습 탭 면접 결과에서 약점을 과제로 담으면 여기로 간다.
 * 목표 화면에는 나오지 않고, 연습 탭과 오늘 할 일에 나온다
 */
export const PRACTICE_GOAL_ID = 'practice';

/** 약점 하나를 연습하러 가는 주소. 인적성 약점은 그 유형 다시 풀기, 나머지는 약점 지도에서 그 약점을 연다 */
export function weaknessHref(key: string): string {
  const kind = kindOfWeakness(key);
  return kind ? aptitudeDrillHref([kind]) : `#/me/weakness/${encodeURIComponent(key)}`;
}

/**
 * 목표 없이 담은 연습 과제 중 이번 면접으로 끝난 것. 목표 과제와 같은 규칙(practiceDoneBy)인데,
 * 어느 면접이든(연습 탭이든 목표 모의면접이든) 담은 뒤에 본 것이면 센다
 */
export function soloPracticeDone(quests: Quest[], session: InterviewSession): Quest[] {
  return quests.filter((q) => q.goalId === PRACTICE_GOAL_ID && q.status === 'accepted' && q.category === 'practice' && practiceDoneBy(q, session));
}

/**
 * 연습 과제(약점 고치기)를 끝낼 수 있는 모의면접인지: 과제를 담은 뒤 세 문항 이상 답했고,
 * 과제가 겨냥한 약점이 그 면접에서 다시 나오지 않았을 때. 약점을 잴 수 없는 답변뿐이면(기기 받아쓰기의 말버릇 등) 세 문항 답한 것으로 본다.
 */
export function practiceDoneBy(quest: Pick<Quest, 'weaknessKey' | 'createdAt'>, session: InterviewSession): boolean {
  if (Date.parse(session.createdAt) < Date.parse(quest.createdAt)) return false;
  const answers = session.answers.filter((a) => a.transcript.trim());
  if (answers.length < 3) return false;
  if (!quest.weaknessKey) return true;
  const seen = answers.flatMap(observeAnswer).filter((o) => o.key === quest.weaknessKey);
  return !seen.some((o) => o.hit);
}

export function practiceQuestFor(w: WeaknessItem): Pick<Quest, 'title' | 'why' | 'category' | 'effort' | 'target' | 'doneWhen'> {
  const aptitude = aptitudeQuestFor(w);
  if (aptitude) return aptitude;
  const base = { category: 'practice' as const, effort: '10분', target: w.label, doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기' };
  switch (w.key) {
    case 'speech:filler':
      return { ...base, title: '"음", "어" 없이 1분 자기소개 3번', why: '생각할 때 "음" 대신 1초 쉬는 습관을 들이면 답변이 훨씬 단단하게 들려요.' };
    case 'speech:overtime':
      return { ...base, title: '결론 먼저 말하기: 90초 안에 경험 답변 2개', why: '첫 문장에 결론을 두면 시간 안에 핵심을 전할 수 있어요.' };
    case 'speech:short':
      return { ...base, title: '경험 답변을 상황-행동-결과로 60초 이상 말하기', why: '구체적인 장면이 들어가야 면접관이 나를 판단할 수 있어요.' };
    case 'speech:pause':
      return { ...base, title: '대표 경험 3개를 키워드로 정리하고 소리 내어 말하기', why: '꺼낼 이야기가 정리돼 있으면 말이 끊기지 않아요.' };
    case 'speech:stutter':
      return { ...base, title: '첫 낱말 떠올리고 한 박자 쉬었다 말하기, 경험 답변 2개', why: '말이 막힐 때 같은 말을 되풀이하는 대신 1초 쉬면 훨씬 차분하게 들려요.' };
    case 'speech:hesitate':
      return { ...base, title: '결론, 이유, 예시 순서를 정하고 60초 답변 3번 말하기', why: '말할 순서가 정해져 있으면 중간에 머뭇거리는 일이 줄어요.' };
    case 'writing:filler':
      return { ...base, title: '"음", "뭐랄까" 없이 경험 답변 2개 쓰고 소리 내어 읽기', why: '글에 쓰는 군말은 말할 때 더 자주 나와요. 생각을 정리한 뒤 첫 문장을 쓰면 줄어요.' };
    case 'speech:hedge':
      return { ...base, title: '"~했습니다"로 끝맺는 답변 연습', why: '단정한 말끝이 자신감 있게 들려요.' };
    case 'content:result':
      return { ...base, title: '마지막 문장을 결과로 끝내는 경험 답변 2개 말하기', why: '무엇이 달라졌는지 말해야 경험이 성과로 들려요. 경험 카드의 결과 칸도 함께 채워 두면 꺼내기 쉬워요.' };
    case 'speech:pace':
      return { ...base, title: '천천히 또박또박 문장 3개 소리 내어 읽기', why: '긴장하면 말이 빨라져요. 쉼표에서 한 박자 쉬면 듣기 편해져요.' };
    case 'content:action':
      return { ...base, title: '"제가 한 일" 중심으로 경험 다시 말하기', why: '팀 이야기보다 내 판단과 행동이 보여야 해요.' };
    case 'content:criteria':
      return { ...base, title: '"무엇을 보고 정하겠다"를 먼저 말하는 상황 답변 2개', why: '결론 앞에 무엇을 보고 정했는지 밝히면 같은 결론도 훨씬 믿음직하게 들려요.' };
    case 'content:risk':
      return { ...base, title: '"이게 안 되면 이렇게 하겠다"로 끝내는 상황 답변 2개', why: '위험과 대안까지 말하면 생각이 한 단계 더 깊어 보여요.' };
    case 'consistency':
      return { ...base, title: '서류와 답변 사실관계 맞추기', why: '기간과 역할, 숫자를 서류와 똑같이 말할 수 있게 정리해요.' };
    default:
      return { ...base, category: 'experience', effort: '1주', doneWhen: '어떤 일을 했는지 적은 글이나 링크', title: `${withJosa(w.label.replace(/ 보여주기$/, ''), '을', '를')} 보여 줄 경험 만들기`, why: '이 역량을 보여줄 경험 카드가 있으면 답변이 훨씬 설득력 있어요.' };
  }
}

// ───────── 성장 능력치 ─────────

export interface GrowthStats {
  speaking: number;
  fit: number;
  experience: number;
  execution: number;
}

export const STAT_LABEL: Record<keyof GrowthStats, string> = {
  speaking: '말하기',
  fit: '회사 적합도',
  experience: '경험',
  execution: '실행력',
};

export interface GrowthInput {
  sessions: InterviewSession[];
  cards: Experience[];
  quests: Quest[];
  /** 실제로 면접을 보고 온 것도 해낸 일로 친다 (면접 날짜가 지난 목표와 복기) */
  goals?: Pick<Goal, 'id' | 'interviewDate' | 'interviewTime' | 'debriefs'>[];
}

/** 면접 한 번을 보고 오면 실행력에 더하는 값. 붙고 떨어지고와 상관없이 보고 온 것만으로 */
export const INTERVIEW_TAKEN_XP = 8;
/** 실행력에 넣는 면접 수 상한. 면접 수만으로 햄스터가 다 크지 않게 */
const INTERVIEW_TAKEN_MAX = 4;

/**
 * 면접이 끝났을 시각이 지났는지. 시작 시각을 알면 1시간 뒤, 모르면 그날 오후 3시부터 본 것으로 친다.
 * 날짜가 지났으면 본 것이다
 */
export function interviewOver(date: string | undefined, time: string | undefined, now = new Date()): boolean {
  if (!date) return false;
  const today = localDay(now);
  if (date < today) return true;
  if (date > today) return false;
  const hm = time?.match(/^(\d{1,2}):(\d{2})$/);
  const [y, m, d] = date.split('-').map(Number);
  const over = hm ? new Date(y, m - 1, d, Number(hm[1]) + 1, Number(hm[2])) : new Date(y, m - 1, d, 15, 0);
  return now >= over;
}

/** 보고 온 면접 수. 목표의 면접 날짜와 복기 날짜를 목표마다 날짜 하나로 센다 (서류와 인적성 복기는 빼고) */
export function interviewsTaken(goals: NonNullable<GrowthInput['goals']>, now = new Date()): number {
  const days = new Set<string>();
  for (const g of goals) {
    if (interviewOver(g.interviewDate, g.interviewTime, now)) days.add(`${g.id}:${g.interviewDate}`);
    for (const d of g.debriefs ?? []) if (d.round !== '서류' && d.round !== '인적성' && d.date && d.date <= localDay(now)) days.add(`${g.id}:${d.date}`);
  }
  return days.size;
}

function firstAttempts(s: InterviewSession): AnswerRecord[] {
  return s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
}

/** 다시 답해서 나아진 점수 중 능력치에 넣는 비중. 첫 시도가 기본이고, 고친 만큼 절반을 더한다 */
export const RETRY_GAIN_WEIGHT = 0.5;

/**
 * 질문마다 첫 시도에, 같은 질문을 다시 답해 나아진 만큼을 더한다.
 * 말하기는 둘 다 말로 답했을 때만, 적합도는 둘 다 평가를 받았을 때만 견준다.
 */
function improvedAttempts(s: InterviewSession): AnswerRecord[] {
  return firstAttempts(s).map((first) => {
    const later = s.answers.filter((b) => b.questionId === first.questionId && b !== first);
    if (!later.length) return first;
    const gain = (base: number, xs: number[]) => (xs.length ? Math.max(0, Math.max(...xs) - base) * RETRY_GAIN_WEIGHT : 0);
    const spoken = deliveryCounts(first) ? later.filter(deliveryCounts).map((b) => b.metrics.deliveryScore) : [];
    const firstFb = trustedFeedback(first);
    const fits = firstFb ? later.flatMap((b) => trustedFeedback(b)?.fitScore ?? []) : [];
    return {
      ...first,
      metrics: { ...first.metrics, deliveryScore: first.metrics.deliveryScore + gain(first.metrics.deliveryScore, spoken) },
      feedback: firstFb && { ...firstFb, fitScore: firstFb.fitScore + gain(firstFb.fitScore, fits) },
    };
  });
}

/** 글자 수 (공백, 문장부호 빼고). "a"나 "ㅇㅇ" 같은 한두 글자 입력은 내용으로 치지 않는다 */
const substance = (t = '') => (t.match(/[가-힣A-Za-z0-9]/g) ?? []).length;
/** 숫자에 단위가 붙은 결과 ("30% 줄였다", "120명", "2주") */
const MEASURED = /\d[\d,.]*\s?(%|퍼센트|배|명|건|개|원|만원|억|시간|분|초|일|주|달|개월|년|점|위|회|곳|kg|ms|MB|GB)/i;

/** 경험 카드 점수: 칸이 채워졌는지가 아니라, 면접에서 꺼낼 만큼 내용이 있는지 본다 */
function cardScore(c: Experience): number {
  const situation = substance(c.situation) >= 15;
  const action = substance(c.action) >= 20;
  const result = substance(c.result) >= 10;
  // 상황, 행동, 결과 중 하나도 제대로 쓰지 않은 카드는 세지 않는다
  if (!situation && !action && !result) return 0;
  let s = 6;
  if (situation) s += 2;
  if (action) s += 3;
  if (result) s += 3;
  if (result && MEASURED.test(c.result)) s += 2;
  return s;
}

/**
 * 과제 제출이 결과물로 인정할 만한지. 한 글자 입력이나 빈 링크로는 실행력이 오르지 않게 한다.
 * 화면(제출 버튼)과 성장 계산이 같은 기준을 쓴다.
 */
export function submissionOk(sub: QuestSubmission | undefined): boolean {
  if (!sub) return false;
  const url = (u = '') => /^https?:\/\/[^\s.]+\.[^\s]+/.test(u.trim());
  switch (sub.kind) {
    case 'cert':
      // 자격증 이름은 두 글자 이상 (같은 글자 되풀이 제외), 합격한 달까지
      return substance(sub.name) >= 2 && !/^(.)\1*$/.test(sub.name.trim()) && /^\d{4}-\d{2}/.test(sub.date);
    case 'portfolio':
      return url(sub.url) && substance(sub.summary) >= 20;
    case 'study':
      return substance(sub.learned) >= 40 || (url(sub.url) && substance(sub.learned) >= 20);
    case 'experience':
      return substance(sub.text) >= 40 || url(sub.url);
    case 'practice':
      return !!sub.sessionId;
  }
}

/** 하루에 실행력으로 인정하는 과제 수. 한꺼번에 몰아서 끝내도 점수가 뛰지 않게 */
const EXECUTION_PER_DAY = 3;

/** 말하기와 회사 적합도 점수를 온전히 인정받는 답변 수 */
export const GROWTH_FULL_AT = 15;
/** 글 답변으로 오를 수 있는 말하기의 최대 비중. 소리 내어 답한 것보다 낮게 둔다 */
export const WRITTEN_SPEAKING_WEIGHT = 0.3;
/** 이보다 짧은 글 답변은 말하기에 넣지 않는다. 한두 마디로 누르기만 해서는 오르지 않게 */
const WRITTEN_MIN_SYLLABLES = 60;

/** 글 답변에서 군말, 흐린 말끝이 적고 결과 문장이 있을수록 높다 */
function writtenHabitScore(a: AnswerRecord): number {
  const h = writingHabits(a.transcript);
  return 100 - Math.min(40, h.fillerTotal * 10) - Math.min(30, h.hedgeCount * 10) - (h.hasResult ? 0 : 20);
}

/**
 * 능력치는 모두 실제 기록에서 계산한다. 접속·클릭으로는 오르지 않는다.
 * asOf를 주면 그 시점까지의 기록만으로 계산해 "어제의 나"와 비교할 수 있다.
 */
export function computeGrowth(input: GrowthInput, asOf?: string): GrowthStats {
  const cutoff = asOf ? Date.parse(asOf) : Infinity;
  const before = (iso?: string) => !iso || Date.parse(iso) <= cutoff;

  const all = input.sessions.filter((s) => s.answers.length > 0 && before(s.createdAt));
  // 점수는 최근 3번의 면접으로, 연습량은 지금까지 전체로 본다
  const answers = all.slice(0, 3).flatMap(improvedAttempts);
  const allAnswers = all.flatMap(firstAttempts);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  // 연습한 양이 찰 때까지는 점수를 그만큼만 인정한다. 답변 하나로 85점이 되지 않게
  const volume = (n: number) => Math.min(1, n / GROWTH_FULL_AT);

  // 말하기는 말로 답한 답변의 전달력으로 본다. 글로 쓴 답변의 전달력 점수는 말하기가 아니다
  // 거의 받아 적히지 않은 답변은 빼서, 빈 답변이 점수를 올리지 않게 한다
  const spoken = answers.filter(deliveryCounts);
  const spokenSpeaking = avg(spoken.map((a) => a.metrics.deliveryScore)) * volume(allAnswers.filter(deliveryCounts).length);
  // 글로만 연습해도 군말과 흐린 말끝을 고친 만큼은 조금 인정한다. 충분히 길게 쓴 답만, 최대 30점까지
  const longEnough = (a: AnswerRecord) => a.typed && countSyllables(a.transcript) >= WRITTEN_MIN_SYLLABLES;
  const written = answers.filter(longEnough);
  const writtenSpeaking = avg(written.map(writtenHabitScore)) * volume(allAnswers.filter(longEnough).length) * WRITTEN_SPEAKING_WEIGHT;
  const speaking = Math.round(Math.max(spokenSpeaking, writtenSpeaking));
  // "이 평가 틀렸어요"를 누른 평가는 평균에도, 연습량에도 넣지 않는다
  const rated = answers.flatMap((a) => trustedFeedback(a) ?? []);
  const fit = Math.round(avg(rated.map((f) => f.fitScore)) * volume(allAnswers.filter((a) => trustedFeedback(a)).length));
  const cards = input.cards.filter((c) => before(c.createdAt));
  const experience = Math.min(100, cards.reduce((s, c) => s + cardScore(c), 0));
  // 결과물을 낸 퀘스트만 실행력에 들어간다 ("했어요" 체크만으로는 오르지 않음)
  const perDay = new Map<string, number>();
  const done = input.quests
    .filter((q) => q.status === 'done' && submissionOk(q.submission) && before(q.doneAt))
    .sort((a, b) => (a.doneAt ?? '').localeCompare(b.doneAt ?? ''))
    .filter((q) => {
      const day = q.doneAt ? localDay(q.doneAt) : '';
      const n = (perDay.get(day) ?? 0) + 1;
      perDay.set(day, n);
      return n <= EXECUTION_PER_DAY;
    });
  // 면접을 보고 온 것도 해낸 일이다. 붙든 떨어지든 조금 자란다
  const taken = Math.min(INTERVIEW_TAKEN_MAX, interviewsTaken(input.goals ?? [], asOf ? new Date(asOf) : new Date()));
  const execution = Math.min(100, done.reduce((s, q) => s + (q.tier === 'required' ? 20 : 12) + (q.cardId ? 5 : 0), 0) + taken * INTERVIEW_TAKEN_XP);
  return { speaking, fit, experience, execution };
}

export interface GrowthLevel {
  level: number;
  stage: 0 | 1 | 2 | 3 | 4;
  stageName: string;
  total: number;
  toNext: number;
}

const STAGES = ['준비 시작', '경험 탐험가', '면접 도전자', '준비된 지원자', '합격 준비 완료'];
const STAGE_AT = [0, 60, 140, 230, 320];

/**
 * peakStage: 지금까지 가장 높았던 단계. 능력치는 최근 면접으로 오르내려도 한 번 자란 햄스터는 작아지지 않는다
 */
export function growthLevel(s: GrowthStats, peakStage = 0): GrowthLevel {
  const total = s.speaking + s.fit + s.experience + s.execution;
  let stage = 0;
  for (let i = 0; i < STAGE_AT.length; i++) if (total >= STAGE_AT[i]) stage = i;
  stage = Math.max(stage, Math.min(STAGE_AT.length - 1, Math.max(0, Math.floor(peakStage))));
  const next = STAGE_AT[stage + 1];
  return {
    level: Math.floor(total / 20) + 1,
    stage: stage as GrowthLevel['stage'],
    stageName: STAGES[stage],
    total,
    toNext: next ? Math.max(0, next - total) : 0,
  };
}

// ───────── 오늘 할 일 ─────────

const squashText = (t: string) => t.replace(/\s+/g, '');

export interface TodayTask {
  kind: 'profile' | 'discovery' | 'goal' | 'research' | 'roadmap' | 'quest' | 'interview' | 'practice' | 'debrief' | 'daily' | 'dday' | 'deadline' | 'retry';
  title: string;
  detail: string;
  href: string;
  /** D-day 할 일만: 면접 날짜. 제목 앞 D-n 없이 쓸 곳(위젯)이 이 날짜로 다시 센다 */
  date?: string;
  /** D-day 할 일만: 제목에서 D-n을 뺀 단계 이름 */
  step?: string;
  /** 햄스터가 오늘 화면 말풍선으로 할 말. 없으면 종류에 맞는 기본 말 */
  say?: string;
  /** 오늘 몫을 이미 끝낸 할 일 (오늘의 3분 면접) */
  done?: boolean;
  /** 면접 본 날의 조용한 할 일. 이게 있으면 다른 할 일과 응원 말을 더하지 않는다 */
  quiet?: boolean;
}

/**
 * 면접을 보고 온 날의 할 일 하나: 받은 질문 적어 두기(말로 털어놓아도 됨). 위로나 응원 말은 하지 않는다.
 * 오늘 본 면접이 끝났을 시각이 지났고 아직 복기가 없을 때만
 */
export function interviewDayTask(goals: Goal[], now = new Date()): TodayTask | null {
  const today = localDay(now);
  const g = activeGoals(goals).find((x) => x.interviewDate === today && interviewOver(x.interviewDate, x.interviewTime, now) && !(x.debriefs ?? []).some((d) => d.date >= today));
  if (!g) return null;
  return { kind: 'debrief', title: '받은 질문 적어 두기', detail: `${g.company} 면접에서 받은 질문만 적어 두면 돼요. 말로 털어놓아도 돼요.`, href: debriefHref(g.id), say: '오늘은 받은 질문만 적어 두면 돼요.', quiet: true };
}

/** 보관하지 않은 목표만. 보관한 목표는 오늘 할 일에서 뺀다 */
export function activeGoals(goals: Goal[]): Goal[] {
  return goals.filter((g) => !g.archivedAt);
}

export function todayTasks(args: {
  goals: Goal[];
  cards: Experience[];
  quests: Quest[];
  sessions: InterviewSession[];
  weakness: WeaknessMap;
  hasJobInterest?: boolean;
  provider?: ProviderId;
  today?: Date;
  dailyMinutes?: number;
  /** 목표마다 면접 당일 아침 10분을 끝낸 날 ('YYYY-MM-DD'나 ISO 시각). ddayPlan의 warmupDone으로 넘긴다 */
  warmupDone?: Record<string, string[]>;
}): TodayTask[] {
  const { cards, quests, sessions, weakness } = args;
  const goals = activeGoals(args.goals);
  const now = args.today ?? new Date();
  // 면접 보고 온 날에는 받은 질문 적어 두기 하나만 조용히 둔다
  const quiet = interviewDayTask(goals, now);
  if (quiet) return [quiet];
  const tasks: TodayTask[] = [];
  const discovery: TodayTask = { kind: 'discovery', title: '대화로 경험 찾기', detail: '대화하듯 답하면 면접에서 꺼낼 경험 카드가 만들어져요.', href: '#/me/discover' };
  const goal: TodayTask = args.hasJobInterest
    ? { kind: 'goal', title: '나에게 맞는 공고로 목표 정하기', detail: '희망 직무에 맞는 공고를 골라 두었어요. 하나 골라 준비를 시작해요.', href: '#/jobs' }
    : { kind: 'goal', title: '목표 회사 정하기', detail: '회사와 직무를 정하면 여정이 시작돼요.', href: '#/goal/new' };
  // 경험 카드가 하나도 없으면 경험 찾기부터, 하나라도 있으면 목표 정하기를 먼저 권한다.
  // AI 없이 체험 중이면 경험 찾기가 예시로만 돌아서, 공고로 목표 정하기를 먼저 권한다
  const goalFirst = !cards.length && args.provider === 'demo';
  if (!cards.length && !goalFirst) tasks.push(discovery);
  if (!goals.length) tasks.push(goal);
  if (cards.length === 1 || goalFirst) tasks.push(discovery);
  // 목표마다 할 일. 단계 이름(회사 알아보기, 나와 비교하기)과 같은 말을 쓴다
  const perGoal = goals.map((g) => {
    const list: TodayTask[] = [];
    if (!g.research) list.push({ kind: 'research', title: `${g.company} 회사 알아보기`, detail: '면접 질문과 준비 과제가 이 회사에 맞춰져요.', href: `#/goal/${g.id}` });
    else if (!g.roadmap) list.push({ kind: 'roadmap', title: `${g.company} 나와 비교하기`, detail: '내 경험과 비교해 채울 과제를 제안해요.', href: `#/goal/${g.id}` });
    // 남은 일정에 맞춰 짠 계획이 있으면 오늘 놓인 과제 하나만. 없으면 담은 과제 둘
    const plan = livePlan(g, quests, args.dailyMinutes ?? DEFAULT_DAILY_MINUTES, now);
    if (plan) {
      const t = todaySlot(plan, now);
      if (t) list.push({ kind: 'quest', title: t.slot.title, detail: `${g.company} 계획의 오늘 몫이에요. ${minutesLabel(t.minutes)}이면 돼요.`, href: `#/goal/${g.id}` });
    } else {
      const active = quests.filter((q) => q.goalId === g.id && q.status === 'accepted');
      for (const q of active.slice(0, 2)) list.push({ kind: 'quest', title: q.title, detail: `${g.company} ${q.tier === 'required' ? '필수 과제' : '준비 과제'}`, href: `#/goal/${g.id}` });
    }
    // 내 자소서 문장에서 나온 질문 중 아직 말로 답하지 않은 것 하나. 문장을 그대로 짚어 권한다
    const ask = nextLetterQuestion(g, sessions);
    if (ask) {
      const quote = letterQuote(ask.item.sentence);
      list.push({ kind: 'interview', title: `${g.company} 자소서 질문 답하기`, detail: `"${quote}", 면접관이 먼저 물어봐요.`, href: `#/goal/${g.id}/ask/${ask.index}`, say: `"${quote}", ${g.company} 면접에서 꼭 물어봐요. 말로 답해 볼까요?` });
    } else if (goalLetterText(g) && !g.docFollowUps?.length) {
      list.push({ kind: 'interview', title: `${g.company} 자소서에서 나올 질문 찾기`, detail: '내가 쓴 숫자와 강한 표현부터 면접관이 물어요.', href: `#/goal/${g.id}/form` });
    }
    if (g.research && !goalSessions(sessions, g.id).some((s) => s.answers.length)) {
      list.push({ kind: 'interview', title: `${g.company} 첫 모의면접`, detail: '지금 한 번 해 두면 나아진 게 보여요.', href: `#/goal/${g.id}` });
    }
    return list;
  });
  // 약점 할 일: 이미 과제로 담은 약점은 과제가 할 일로 떠 있으니 다시 내지 않는다
  const taken = new Set(quests.filter((q) => q.status === 'accepted' && q.weaknessKey).map((q) => q.weaknessKey));
  const takenTitles = new Set(perGoal.flat().map((t) => t.title));
  const w = topWeaknesses(weakness, 5).find((x) => !taken.has(x.key) && !takenTitles.has(practiceQuestFor(x).title));
  const drillKind = w && kindOfWeakness(w.key);
  // 목표 없이 담아 둔 연습 과제가 있으면 그게 먼저 (내가 고른 것이라). 하나만
  const solo = quests.find((q) => q.goalId === PRACTICE_GOAL_ID && q.status === 'accepted' && q.weaknessKey);
  const practice: TodayTask[] = solo
    ? [{ kind: 'practice', title: solo.title, detail: `담아 둔 연습 과제예요. 약점: ${solo.target}`, href: weaknessHref(solo.weaknessKey!) }]
    : w
      ? [{ kind: 'practice', title: practiceQuestFor(w).title, detail: `약점: ${w.label}`, href: drillKind ? aptitudeDrillHref([drillKind]) : '#/me/weakness' }]
      : [];
  // 첫 목표의 할 일 다음에 약점 할 일을 둔다. 목표가 여러 개여도 약점 연습이 밀려나지 않게
  tasks.push(...(perGoal[0] ?? []), ...practice, ...perGoal.slice(1).flat());
  // 면접이 일주일 안이면 D-day 할 일을 가장 먼저
  for (const g of goals) {
    const plan = ddayPlan(g, sessions, now, { warmupDone: args.warmupDone?.[g.id] });
    // 당일 아침 10분을 이미 끝냈으면 다시 권하지 않는다
    if (plan?.todayStep && plan.daysLeft <= 7 && !plan.todayStep.done) {
      tasks.unshift({ kind: 'dday', title: `D-${plan.daysLeft === 0 ? 'Day' : plan.daysLeft} ${plan.todayStep.title}`, detail: `${g.company} ${plan.todayStep.detail}`, href: plan.todayStep.action === 'rehearsal' ? `#/goal/${g.id}/rehearsal` : plan.todayStep.action === 'warmup' ? `#/morning/${g.id}` : `#/goal/${g.id}`, date: g.interviewDate, step: plan.todayStep.title });
    }
  }
  // 다른 전형 일정이 사흘 안이면 알린다 (인적성은 모의검사로, 면접은 목표 화면으로)
  for (const g of goals) {
    for (const e of g.schedule ?? []) {
      const left = daysUntil(e.date, now);
      // 과제 기간이면 오늘 할 체크포인트를 (과제를 받은 날부터 마감까지)
      const step = isTaskEvent(e) ? currentTaskStep(e, now) : null;
      if (step) {
        tasks.unshift({ kind: 'dday', title: `${g.company} 과제 ${step.title}`, detail: step.detail, href: eventHref(g, e), date: e.date, step: step.title });
        continue;
      }
      if (left < 0 || left > 3) continue;
      const when = left === 0 ? '오늘' : left === 1 ? '내일' : `D-${left}`;
      const detail =
        e.kind === '인적성 검사' || e.kind === 'AI 역량검사'
          ? '실전처럼 시간을 재고 모의검사를 한 번 풀어 봐요.'
          : isTaskEvent(e)
            ? e.task?.start
              ? '내기 전에 부분마다 문제 정의의 어디를 해결하는지 확인해요.'
              : '과제를 받은 날을 넣으면 중간에 멈춰 볼 곳 세 번을 알려 드려요.'
            : '예상 질문 몇 개를 소리 내어 답해 봐요.';
      tasks.unshift({ kind: 'dday', title: `${when} ${g.company} ${eventName(e)}`, detail, href: eventHref(g, e), date: e.date, step: eventName(e) });
    }
  }
  // 서류 마감이 일주일 안이거나 지났는데 지원 표시가 없으면 먼저 알린다
  for (const g of goals) {
    const d = deadlineGuide(g);
    if (d && d.daysLeft <= 7) tasks.unshift({ kind: 'deadline', title: d.title, detail: d.detail, href: `#/goal/${g.id}` });
  }
  // 면접 날이 지났는데 복기가 없으면 먼저 권한다
  const today = localDay(now);
  for (const g of goals) {
    if (!g.interviewDate || g.interviewDate > today || (g.debriefs ?? []).some((d) => d.date >= g.interviewDate!)) continue;
    const debrief = { kind: 'debrief' as const, title: `${g.company} 면접 어땠어요?`, detail: '받은 질문만 먼저 적어 두면 돼요. 1분이면 끝나요.', href: debriefHref(g.id) };
    // 면접 당일에는 워밍업이 먼저, 복기는 뒤에 (면접 보기 전 맨 위에 "어땠어요?"가 뜨지 않게). 다음 날부터는 맨 앞에
    if (g.interviewDate === today) tasks.push(debrief);
    else tasks.unshift(debrief);
  }
  // 최근 면접에서 아쉬웠던 질문에 다시 답하기. 급한 일정(D-day, 마감, 복기) 바로 다음, 다른 할 일보다 앞에
  const retry = retryDue(sessions, now);
  if (retry) {
    const at = tasks.findIndex((t) => t.kind !== 'dday' && t.kind !== 'deadline' && t.kind !== 'debrief');
    const where = isDrill(retry.session) ? retry.session.target.company : `${retry.session.target.company} 모의면접`;
    tasks.splice(at < 0 ? tasks.length : at, 0, {
      kind: 'retry',
      title: `${retry.when} 아쉬웠던 질문 다시 답하기`,
      // 일반 문구 대신 내 답에서 잰 것과 내가 한 말을 그대로 짚는다
      detail: retry.quote ? `"${retry.quote}"라고 답했던 질문이에요. 다시 답하면 첫 시도와 나란히 비교해 드려요.` : `${where} ${retry.n}번 질문이에요. 다시 답하면 첫 시도와 나란히 비교해 드려요.`,
      href: retryHref(retry.session.id),
      say: retry.reason ? `${retry.when} "${shortQuestion(retry.first.question.text)}"에서 ${retry.reason}. 다시 답해 볼까요?` : `${retry.when} "${shortQuestion(retry.first.question.text)}", 지금 다시 답하면 얼마나 나아졌는지 바로 보여요.`,
    });
  }
  const practiced = sessions.some((s) => s.answers.length);
  const doneToday = dailyDoneToday(sessions, now);
  // 3분 면접이 같은 질문을 내면 다시 답하기 하나로 충분하다 (거기서 해야 첫 시도와 비교된다)
  const sameAsDaily = !!retry && squashText(dailyQuestion(sessions, weakness, now, goals).question.text) === squashText(retry.first.question.text);
  if (practiced && !doneToday && !sameAsDaily) tasks.push({ kind: 'daily', title: '오늘의 3분 면접', detail: '하루 한 문제로 감을 유지해요.', href: '#/practice' });
  const out = tasks.slice(0, 5);
  // 오늘 몫을 끝냈으면 자리가 남을 때만 끝난 모습으로 보여 준다
  if (doneToday && out.length < 5) {
    const streak = dailyStreak(sessions, now);
    out.push({ kind: 'daily', title: '오늘의 3분 면접', detail: streak > 1 ? `오늘 몫은 끝났어요. ${streak}일째 이어 가고 있어요.` : '오늘 몫은 끝났어요. 내일도 한 문제만 해요.', href: '#/practice', done: true });
  }
  return out;
}

// ───────── 연습 탭 기록과 목표 기록 나누기 ─────────

// 예전 연습 탭 기록은 kind 없이 저장됐다. 질문 id로 알아본다
const DRILL_QUESTION = /^(daily(-\d+)?|weak|u\d+)$/;

/** 연습 탭에서 한 연습인지 (오늘의 3분 면접, 모르는 질문 받아치기, 약점 질문) */
export function isDrill(s: InterviewSession): boolean {
  if (s.kind) return s.kind === 'drill';
  return s.questions.length > 0 && s.questions.every((q) => DRILL_QUESTION.test(q.id));
}

/** 이 목표로 본 면접만. 연습 탭 연습은 목표 단계와 지원 기록에 넣지 않는다 */
export function goalSessions(sessions: InterviewSession[], goalId: string): InterviewSession[] {
  return sessions.filter((s) => s.goalId === goalId && !isDrill(s));
}

/**
 * 예전에 목표가 붙은 채 저장된 연습 탭 기록에서 목표를 뗀 목록. 바뀐 게 없으면 같은 배열을 돌려준다.
 * 화면들이 goalId로 면접 수를 세기 때문에, 화면에 넘기기 전에 한 번 거친다
 */
export function detachDrills(sessions: InterviewSession[]): InterviewSession[] {
  if (!sessions.some((s) => s.goalId && isDrill(s))) return sessions;
  return sessions.map((s) => (s.goalId && isDrill(s) ? { ...s, goalId: undefined, kind: 'drill' as const } : s));
}

/** 오늘의 3분 면접 기록인지 */
export function isDailySession(s: InterviewSession): boolean {
  if (!s.answers.length) return false;
  return s.drill === 'daily' || (!s.drill && isDrill(s) && s.questions[0]?.id === 'daily');
}

/** 오늘 3분 면접을 한 문제라도 답했는지 */
export function dailyDoneToday(sessions: InterviewSession[], today = new Date()): boolean {
  const day = localDay(today);
  return sessions.some((s) => isDailySession(s) && localDay(s.createdAt) === day);
}

/** 3분 면접을 며칠째 이어 하고 있는지. 오늘 아직 안 했으면 어제까지 센다 */
export function dailyStreak(sessions: InterviewSession[], today = new Date()): number {
  const days = new Set(sessions.filter(isDailySession).map((s) => localDay(s.createdAt)));
  const d = new Date(today);
  if (!days.has(localDay(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(localDay(d))) {
    n += 1;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

// ───────── 다음 한 가지 ─────────

/** 다음 면접에서 지킬 행동 한 줄. 약점 지도의 항목이라 지켰는지 잴 수 있다 */
const NEXT_ONE_TIP: Record<string, string> = {
  'speech:filler': '생각할 땐 "음" 대신 1초 쉬기',
  'speech:overtime': '첫 문장에 결론부터 말하기',
  'speech:short': '상황, 한 일, 결과까지 말하기',
  'speech:pause': '꺼낼 경험을 미리 정해 두고 말하기',
  'speech:hedge': '"~했습니다"로 끝맺기',
  'speech:stutter': '막히면 되풀이하지 말고 한 박자 쉬기',
  'speech:hesitate': '결론, 이유, 예시 순서로 말하기',
  'speech:pace': '쉼표에서 한 박자 쉬며 천천히 말하기',
  'writing:filler': '"음", "뭐랄까" 없이 바로 본론 말하기',
  'content:result': '마지막 문장을 결과로 끝내기',
  'content:action': '"제가 한 일"을 먼저 말하기',
  'content:criteria': '결론 앞에 무엇을 보고 정했는지 한 줄 말하기',
  'content:risk': '위험 하나와 대안 하나 덧붙이기',
  consistency: '서류에 쓴 기간과 숫자 그대로 말하기',
};

export function nextOneTip(w: Pick<WeaknessItem, 'key' | 'label'>): string {
  if (NEXT_ONE_TIP[w.key]) return NEXT_ONE_TIP[w.key];
  if (w.key.startsWith('trait:')) return `${withJosa(plainLabel(w.key.slice(6)), '이', '가')} 드러난 장면 하나 넣기`;
  return practiceQuestFor(w as WeaknessItem).title;
}

/** 이번 면접에서 걸린 약점을 약점 지도에서 자주 나온 순서로 */
export function sessionWeaknesses(session: InterviewSession, weakness: WeaknessMap): WeaknessItem[] {
  const hits = new Map<string, Observation>();
  for (const a of firstAttempts(session)) for (const o of observeAnswer(a)) if (o.hit && !hits.has(o.key)) hits.set(o.key, o);
  return [...hits.values()]
    .map((o) => weakness[o.key] ?? { key: o.key, kind: o.kind, label: o.label, severity: 0, hits: 1, seen: 1, lastSeen: session.createdAt, history: [] })
    .sort((a, b) => b.severity - a.severity || b.hits - a.hits);
}

/** 이번 면접을 마치고 다음에 고칠 한 가지. 걸린 약점이 없으면 없다 */
export function pickNextOne(session: InterviewSession, weakness: WeaknessMap): NextOne | null {
  const w = sessionWeaknesses(session, weakness)[0];
  return w ? { key: w.key, label: w.label, title: nextOneTip(w), fromSessionId: session.id } : null;
}

/**
 * 이번 면접의 다음 한 가지. AI 정리가 정한 행동이 있으면 그것을 쓰고(key는 비움),
 * 정리가 없으면 이번에 걸린 약점에서 고른다. 약점에서 고른 것만 다음 면접에서 지켰는지 잴 수 있다
 */
export function decideNextOne(session: InterviewSession, weakness: WeaknessMap): NextOne | null {
  const ai = session.summary?.nextOne?.trim();
  if (ai) return { key: '', label: '', title: ai, fromSessionId: session.id };
  return pickNextOne(session, weakness);
}

/** 이 면접 전에 마지막으로 정해 둔 한 가지 */
export function lastNextOne(sessions: InterviewSession[], exceptId?: string): NextOne | null {
  const prev = sessions
    .filter((s) => s.id !== exceptId && s.nextOne && s.answers.length)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return prev?.nextOne ?? null;
}

/** 지난번에 정한 한 가지를 이번 면접에서 지켰는지. 이번 답변으로 잴 수 없으면 null */
export function focusCheck(session: InterviewSession): { kept: boolean; hits: number; seen: number } | null {
  const focus = session.focus;
  if (!focus?.key) return null;
  let seen = 0;
  let hits = 0;
  for (const a of firstAttempts(session))
    for (const o of observeAnswer(a))
      if (o.key === focus.key) {
        seen += 1;
        if (o.hit) hits += 1;
      }
  return seen ? { kept: hits === 0, hits, seen } : null;
}

// ───────── 눈에 보이는 성장 순간 ─────────

export interface GrowthMoment {
  key: 'filler' | 'delivery' | 'overtime' | 'retry' | 'first';
  text: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 이번 면접에서 잰 값으로 "자란 순간"을 찾는다. 지난번 말로 답한 면접과 견주고, 다시 답해 나아진 것도 본다.
 * 측정값이 나아진 것만 말한다
 */
export function growthMoments(session: InterviewSession, sessions: InterviewSession[]): GrowthMoment[] {
  // 점수는 매길 만큼 말한 답만, 말버릇은 말한 그대로 받아 적은 답만 견준다
  const spoken = (s: InterviewSession) => firstAttempts(s).filter(deliveryCounts);
  const mine = spoken(session);
  const out: GrowthMoment[] = [];
  const avg = (xs: AnswerRecord[], f: (a: AnswerRecord) => number) => xs.reduce((sum, a) => sum + f(a), 0) / Math.max(1, xs.length);
  const prev = sessions
    .filter((s) => s.id !== session.id && s.createdAt < session.createdAt && spoken(s).length > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (prev && mine.length) {
    const before = spoken(prev);
    const wordyBefore = before.filter(fillersCount);
    const wordyNow = mine.filter(fillersCount);
    const fillerBefore = avg(wordyBefore, (a) => a.metrics.fillerPerMin);
    const fillerNow = avg(wordyNow, (a) => a.metrics.fillerPerMin);
    if (wordyBefore.length && wordyNow.length && fillerBefore >= 1 && fillerNow <= fillerBefore * 0.7) out.push({ key: 'filler', text: `말버릇이 1분에 ${round1(fillerBefore)}번에서 ${round1(fillerNow)}번으로 줄었어요` });
    const deliveryUp = Math.round(avg(mine, (a) => a.metrics.deliveryScore) - avg(before, (a) => a.metrics.deliveryScore));
    if (deliveryUp >= 5) out.push({ key: 'delivery', text: `전달력이 지난번보다 ${deliveryUp}점 올랐어요` });
    const overBefore = before.filter((a) => a.metrics.timeStatus === 'over').length / before.length;
    const overNow = mine.filter((a) => a.metrics.timeStatus === 'over').length / mine.length;
    if (overBefore > 0 && overNow === 0) out.push({ key: 'overtime', text: '이번엔 시간을 넘긴 답이 하나도 없어요' });
  }
  // 같은 질문을 다시 답해 나아진 만큼
  let best = 0;
  for (const first of mine) {
    const later = session.answers.filter((b) => b.questionId === first.questionId && b !== first && deliveryCounts(b));
    for (const b of later) best = Math.max(best, b.metrics.deliveryScore - first.metrics.deliveryScore);
  }
  if (best >= 5) out.push({ key: 'retry', text: `다시 답한 질문에서 전달력이 ${Math.round(best)}점 올랐어요` });
  if (!prev && mine.length && !out.length) out.push({ key: 'first', text: '처음으로 소리 내어 답했어요. 오늘 잰 값이 앞으로 견줄 출발점이에요' });
  return out;
}

// ───────── 연습 탭: 하루 3분 면접, 말하기 훈련 ─────────

/** 회사를 정하지 않은 연습에서 쓰는 기본 기준 */
export const GENERIC_INSIGHT: CompanyInsight = {
  companySummary: '회사와 상관없이 기본기를 다지는 연습이에요.',
  talentTraits: [
    { trait: '문제 해결', description: '문제를 정의하고 끝까지 풀어내는 힘', evidence: '', verified: false },
    { trait: '협업과 소통', description: '다른 사람과 목표를 맞추는 힘', evidence: '', verified: false },
    { trait: '성장', description: '실패에서 배우고 빠르게 익히는 힘', evidence: '', verified: false },
  ],
  roleExpectations: [],
  pastQuestions: [],
  sources: [],
  caveats: '',
};

const DAILY_BANK: Record<string, string[]> = {
  'speech:filler': ['최근에 가장 뿌듯했던 일을 1분 안에 말해 주세요.', '본인을 한 단어로 표현하면 무엇인가요?'],
  'speech:overtime': ['30초 안에 본인의 강점 하나를 말해 주세요.', '지원한 직무를 한 문장으로 설명해 주세요.'],
  'speech:short': ['어려운 일을 끝까지 해낸 경험을 들려주세요.', '팀에서 내가 맡았던 역할을 구체적으로 말해 주세요.'],
  'speech:pause': ['요즘 관심 있게 보는 산업 소식이 있나요?', '처음 보는 일을 맡으면 어떻게 시작하나요?'],
  'speech:hedge': ['본인이 이 직무에 잘 맞는 이유를 말해 주세요.', '5년 뒤 어떤 모습이고 싶나요?'],
  'speech:stutter': ['가장 자신 있는 경험 하나를 천천히 말해 주세요.', '지원 동기를 세 문장으로 말해 주세요.'],
  'speech:hesitate': ['본인의 강점과 그 강점이 드러난 장면을 말해 주세요.', '최근에 해결한 문제 하나를 결론부터 말해 주세요.'],
  'speech:pace': ['지원한 직무를 고른 이유를 천천히 말해 주세요.', '가장 자신 있는 역량 하나를 예시와 함께 말해 주세요.'],
  'content:result': ['성과를 냈던 경험과 그 결과를 말해 주세요.', '무언가를 개선해 본 경험이 있나요?'],
  'content:action': ['팀 프로젝트에서 내가 직접 한 일을 말해 주세요.', '갈등이 생겼을 때 내가 한 행동을 말해 주세요.'],
  'content:criteria': ['신제품 출시와 기존 제품 개선 중 하나만 할 수 있다면 무엇을 먼저 하겠어요?', '예산이 절반으로 줄면 어떤 일부터 줄이겠어요?'],
  'content:risk': ['맡은 사업의 매출이 석 달째 줄고 있다면 어떻게 하겠어요?', '내가 낸 계획에 팀장이 반대하면 어떻게 하겠어요?'],
  consistency: ['이력서에 쓴 경험 하나를 골라 자세히 설명해 주세요.'],
  default: ['1분 자기소개 부탁드립니다.', '최근에 새로 배운 것이 있나요?', '실패했던 경험과 거기서 배운 점을 말해 주세요.', '동료와 의견이 달랐던 경험을 말해 주세요.'],
};

/** 면접이 이 날 안으로 다가오면 3분 면접에 차례가 된 질문을 여러 개(MAX_DUE_BURST까지) 낸다 */
export const DUE_BURST_DAYS = 3;
export const MAX_DUE_BURST = 3;

/** 가장 가까운 앞으로의 면접 날 (보관하지 않은 목표, 오늘 포함). 없으면 null */
export function nextInterviewDay(goals: Pick<Goal, 'interviewDate' | 'archivedAt'>[], today = new Date()): string | null {
  const days = goals.filter((g) => !g.archivedAt && g.interviewDate && daysUntil(g.interviewDate, today) >= 0).map((g) => g.interviewDate.slice(0, 10));
  return days.sort()[0] ?? null;
}

interface DueReview {
  q: InterviewQuestion;
  retrievability: number;
  score: number;
}

/**
 * 간격 반복(review.ts)으로 오늘 다시 물을 차례가 된 질문들. 기억이 덜 남은(get_retrievability가 낮은) 질문부터.
 * - 점수는 AI 내용 점수만 본다. 내용 점수가 없는 답(평가 실패, 틀렸다고 표시한 평가)은 차례 계산에서 뺀다
 * - 시각은 그 답을 한 시각(answeredAt). 없는 예전 기록은 면접 시작 시각
 * - 그 질문을 받은 목표에 면접 날이 있으면 그날, 없으면 가장 가까운 면접 날에 맞춰 간격을 줄인다
 */
export function dueReviews(sessions: InterviewSession[], today = new Date(), goals: Goal[] = []): DueReview[] {
  const scoreOf = (a: AnswerRecord) => {
    const s = trustedFeedback(a)?.contentScore;
    return typeof s === 'number' && Number.isFinite(s) ? s : null;
  };
  const nearest = nextInterviewDay(goals, today);
  const goalDay = new Map(goals.filter((g) => !g.archivedAt && g.interviewDate && daysUntil(g.interviewDate, today) >= 0).map((g) => [g.id, g.interviewDate.slice(0, 10)]));
  // 말만 조금 바꾼 질문(AI가 다시 쓴 질문)은 같은 카드로 묶는다 (sameQuestionGroups)
  const groups = new QuestionGroups();
  const byQuestion = new Map<string, { q: InterviewQuestion; day: string | null; tries: { at: string; score: number | null }[] }>();
  for (const s of [...sessions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    for (const a of s.answers) {
      const k = groups.keyOf(a.question.text);
      const entry = byQuestion.get(k) ?? { q: a.question, day: null, tries: [] };
      entry.day = (s.goalId && goalDay.get(s.goalId)) || entry.day;
      entry.tries.push({ at: a.answeredAt ?? s.createdAt, score: scoreOf(a) });
      byQuestion.set(k, entry);
    }
  }
  const asked = askedOn(sessions, today, groups);
  const todayDay = localDay(today);
  return [...byQuestion.values()]
    .map(({ q, day, tries }) => {
      // 오늘 이미 답한 질문은 다시 내지 않는다
      if (asked.has(q.text)) return null;
      const ordered = [...tries].sort((x, y) => x.at.localeCompare(y.at));
      const firstWeak = ordered.findIndex((t) => t.score !== null && t.score < 70);
      if (firstWeak < 0) return null;
      const state = reviewState(ordered.slice(firstWeak), { interviewDay: day ?? nearest, now: today });
      if (!state || state.mastered || state.dueDay > todayDay) return null;
      return { q, retrievability: state.retrievability, score: ordered[firstWeak].score ?? 50 };
    })
    .filter((x): x is DueReview => !!x)
    .sort((x, y) => x.retrievability - y.retrievability || x.score - y.score);
}

const reviewQuestion = (q: InterviewQuestion, i: number): InterviewQuestion => ({ ...q, id: i ? `daily-${i + 1}` : 'daily', timeLimitSec: Math.min(90, q.timeLimitSec), basis: '전에 아쉬웠던 질문이라 다시 물어봐요', askedBy: null });

/**
 * 오늘의 3분 면접 질문들. 보통은 하나지만, 면접이 3일 안으로 다가왔고 다시 물을 차례가 된 질문이 여럿이면 최대 3개.
 * 차례가 된 게 없으면 dailyQuestion의 하나를 낸다
 */
export function dailyQuestions(sessions: InterviewSession[], weakness: WeaknessMap, today = new Date(), goals: Goal[] = []): { questions: InterviewQuestion[]; reason: string } {
  const near = nextInterviewDay(goals, today);
  const burst = near !== null && daysUntil(near, today) <= DUE_BURST_DAYS;
  const due = dueReviews(sessions, today, goals);
  if (burst && due.length > 1) {
    const picked = due.slice(0, MAX_DUE_BURST);
    return { questions: picked.map((d, i) => reviewQuestion(d.q, i)), reason: `면접이 가까워서 아쉬웠던 질문 ${picked.length}개를 다시 풀어 봐요` };
  }
  const one = dailyQuestion(sessions, weakness, today, goals);
  return { questions: [one.question], reason: one.reason };
}

/**
 * 오늘의 3분 면접 질문 하나.
 * 아쉬웠던(내용 점수 70점 미만) 적이 있는 질문을 간격 반복(review.ts)으로 다시 내고, 차례가 된 게 없으면 약점 지도에 맞는 질문을 고른다.
 * - 그날 앱을 열지 않았어도 지난 차례는 다음에 열 때 묻는다
 * - 다시 답해서 충분히 익히면 그 질문은 그만 묻는다
 * - 면접이 3일 안이면 dailyQuestions가 여러 개를 낸다
 */
export function dailyQuestion(sessions: InterviewSession[], weakness: WeaknessMap, today = new Date(), goals: Goal[] = []): { question: InterviewQuestion; reason: string } {
  const due = dueReviews(sessions, today, goals)[0];
  if (due) return { question: reviewQuestion(due.q, 0), reason: '전에 아쉬웠던 질문을 다시 풀어 봐요' };
  const groups = new QuestionGroups();
  const byQuestion = new Set(sessions.flatMap((s) => s.answers.map((a) => groups.keyOf(a.question.text))));
  const asked = askedOn(sessions, today, groups);
  const dayMs = 86400000;
  // 다시 물을 질문이 없으면, 내가 쌓은 질문(실제 면접 복기, 내 자소서) 중 아직 답해 보지 않은 것부터
  const own = ownQuestion(goals, (t) => byQuestion.has(groups.find(t) ?? ''), asked, Math.floor(today.getTime() / dayMs));
  if (own) return own;
  const top = topWeaknesses(speakingWeakness(weakness), 1)[0];
  const pool = DAILY_BANK[top?.key ?? 'default'] ?? DAILY_BANK.default;
  const seed = Math.floor(today.getTime() / dayMs);
  const text = pickUnasked([pool, DAILY_BANK.default], seed, asked);
  return {
    question: { id: 'daily', text, category: top && SITUATION_WEAKNESS.has(top.key) && pool.includes(text) ? 'situation' : 'experience', intent: top ? `${nextOneTip(top)} 연습` : '하루 한 번 감 유지하기', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null },
    reason: top ? `요즘 자주 나오는 약점을 고쳐 봐요: ${nextOneTip(top)}` : '하루 한 번 감을 유지해요',
  };
}

/**
 * 오늘의 3분 면접에 낼 "내 질문". 실제 면접에서 받은 질문(아쉬웠던 것 먼저), 그다음 내 자소서에서 나올 질문.
 * 한 번이라도 답해 본 질문은 빼고, 보관한 목표의 질문도 뺀다. 같은 무리 안에서는 날마다 돌아가며 고른다.
 */
function ownQuestion(goals: Goal[], answered: (text: string) => boolean, asked: Set<string>, seed: number): { question: InterviewQuestion; reason: string } | null {
  const fresh = (t: string) => t.trim().length > 4 && !answered(t) && !asked.has(t);
  const active = goals.filter((g) => !g.archivedAt);
  const debrief = (felt: 'meh' | 'good') =>
    active.flatMap((g) => (g.debriefs ?? []).flatMap((d) => d.questions.filter((q) => q.felt === felt && fresh(q.text)).map((q) => ({ g, text: q.text }))));
  const groups = [
    { list: debrief('meh'), basis: '실제 면접에서 받은 질문이에요', reason: (c: string) => `${c} 면접에서 아쉬웠던 질문을 다시 풀어 봐요` },
    // 다른 지원에서 가져온 질문 (practicedMatch.ts questionsToCarry)
    {
      list: active.flatMap((g) => (g.queuedQuestions ?? []).filter((q) => q.from === 'carried' && fresh(q.text)).map((q) => ({ g, text: q.text }))),
      basis: '다른 면접에서 실제로 받은 질문이에요',
      reason: (c: string) => `${c} 면접 전에, 다른 면접에서 받은 질문을 미리 풀어 봐요`,
    },
    { list: debrief('good'), basis: '실제 면접에서 받은 질문이에요', reason: (c: string) => `${c} 면접에서 받은 질문으로 감을 이어 가요` },
    {
      list: active.flatMap((g) => (g.docFollowUps ?? []).filter((x) => fresh(x.question)).map((x) => ({ g, text: x.question }))),
      basis: '내 자소서 문장에서 나온 질문이에요',
      reason: (c: string) => `${c} 자소서에서 나올 질문을 미리 풀어 봐요`,
    },
  ];
  const group = groups.find((x) => x.list.length);
  if (!group) return null;
  const pick = group.list[seed % group.list.length];
  return {
    question: { id: 'daily', text: pick.text, category: 'experience', intent: '내가 실제로 받을 질문에 미리 답해 보기', traitsProbed: [], timeLimitSec: 90, fromPastQuestion: group !== groups[groups.length - 1], basis: group.basis, askedBy: null },
    reason: group.reason(pick.g.company),
  };
}

/**
 * 이번 주에 소리 내어(또는 글로) 답한 날. 월요일부터 센다.
 * 연속 기록 대신 지난주의 나와 비교해, 하루 빠져도 잃는 게 없게 한다.
 */
export function weekPractice(sessions: InterviewSession[], today = new Date()): { days: boolean[]; thisWeek: number; lastWeek: number } {
  const practiced = new Set(sessions.filter((s) => s.answers.length).map((s) => localDay(s.createdAt)));
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const dayAt = (offset: number) => localDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset));
  const days = Array.from({ length: 7 }, (_, i) => practiced.has(dayAt(i)));
  const lastWeek = Array.from({ length: 7 }, (_, i) => practiced.has(dayAt(i - 7))).filter(Boolean).length;
  return { days, thisWeek: days.filter(Boolean).length, lastWeek };
}

/** 그날 이미 받은 질문 */
/**
 * 오늘 받은 질문. groups를 주면 오늘 받은 질문과 같은 묶음의 다른 말투도 받은 것으로 본다
 * (has로 묻는 글이 받은 질문과 비슷하면 true)
 */
function askedOn(sessions: InterviewSession[], today: Date, groups?: QuestionGroups): Set<string> {
  const day = localDay(today);
  const texts = sessions.filter((s) => localDay(s.createdAt) === day).flatMap((s) => s.answers.map((a) => a.question.text));
  const set = new Set(texts);
  if (!groups) return set;
  const keys = new Set(texts.map((t) => groups.keyOf(t)));
  const has = set.has.bind(set);
  set.has = (t: string) => has(t) || keys.has(groups.find(t) ?? '');
  return set;
}

/** 같은 질문으로 보는 비슷함 (askedSimilarity). 미리 연습한 질문 짝(SIMILAR_AT 0.5)보다 훨씬 높게 잡아 다른 질문을 묶지 않는다 */
export const SAME_QUESTION_AT = 0.8;

/** 질문 글을 묶음 열쇠로 바꾼다. 처음 본 글이 그 묶음의 열쇠가 된다 */
export function questionGroupKey(text: string): string {
  return normalizeQuestion(text).replace(/\s/g, '');
}

/**
 * 질문 묶음. 띄어쓰기, 문장부호만 다른 질문은 바로 같은 열쇠로, 말만 조금 바꾼 질문은 askedSimilarity가 SAME_QUESTION_AT 이상이면 같은 묶음으로 본다.
 * 저장된 기록은 그대로 두고 읽을 때마다 묶어서, 예전 기록도 그대로 쓴다
 */
export class QuestionGroups {
  private reps: { key: string; text: string }[] = [];
  private exact = new Map<string, string>();

  /** 이미 있는 묶음의 열쇠. 없으면 undefined */
  find(text: string): string | undefined {
    const k = questionGroupKey(text);
    if (!k) return undefined;
    const hit = this.exact.get(k);
    if (hit) return hit;
    let best: { key: string; score: number } | undefined;
    for (const r of this.reps) {
      const score = askedSimilarity(r.text, text);
      if (score >= SAME_QUESTION_AT && (!best || score > best.score)) best = { key: r.key, score };
    }
    if (best) this.exact.set(k, best.key);
    return best?.key;
  }

  /** 묶음 열쇠. 맞는 묶음이 없으면 새 묶음을 만든다 */
  keyOf(text: string): string {
    const found = this.find(text);
    if (found) return found;
    const k = questionGroupKey(text);
    this.reps.push({ key: k, text });
    this.exact.set(k, k);
    return k;
  }
}

/** 오늘 아직 안 받은 질문을 고른다. 모두 받았으면 첫 묶음에서 고른다 */
function pickUnasked(pools: string[][], seed: number, asked: Set<string>): string {
  for (const pool of pools) {
    for (let k = 0; k < pool.length; k++) {
      const text = pool[(seed + k) % pool.length];
      if (!asked.has(text)) return text;
    }
  }
  return pools[0][seed % pools[0].length];
}

/** 약점 지도의 한 항목을 고치는 3분 면접 질문 */
export function weaknessQuestion(w: Pick<WeaknessItem, 'key' | 'label'>, sessions: InterviewSession[] = [], today = new Date()): InterviewQuestion {
  const trait = w.key.startsWith('trait:') ? plainLabel(w.key.slice(6)) : '';
  const pool = trait ? [`${withJosa(trait, '이', '가')} 드러난 경험을 하나 말해 주세요.`, `${withJosa(trait, '을', '를')} 보여 준 장면을 결과까지 말해 주세요.`] : DAILY_BANK[w.key] ?? DAILY_BANK.default;
  const text = pickUnasked([pool, DAILY_BANK.default], Math.floor(today.getTime() / 86400000), askedOn(sessions, today));
  return {
    id: 'weak',
    text,
    category: SITUATION_WEAKNESS.has(w.key) && pool.includes(text) ? 'situation' : 'experience',
    intent: `${nextOneTip(w)} 연습`,
    traitsProbed: trait ? [trait] : [],
    timeLimitSec: 60,
    fromPastQuestion: false,
    basis: `약점 지도에서 고른 질문이에요: ${plainLabel(w.label)}`,
    askedBy: null,
  };
}

/** 모르는 질문에 침착하게 답하는 연습용 질문 */
export const UNKNOWN_QUESTIONS: string[] = [
  '우리 회사 작년 매출이 얼마인지 알고 계신가요?',
  '지원한 직무에서 요즘 가장 큰 기술 변화는 무엇이라고 보나요?',
  '이 업계에서 우리 회사의 가장 큰 경쟁사는 어디이고, 그 이유는요?',
  '처음 들어 보는 개념인데, 이걸 내일까지 배워야 한다면 어떻게 하시겠어요?',
  '본인 답변에 반대 의견을 낸다면 어떻게 설득하시겠어요?',
  '지금 사용하는 도구 말고 다른 도구를 써야 한다면 어떻게 적응하나요?',
];

/** 천천히 또박또박 말하기 문장 (긴장하면 말이 빨라지는 걸 잡는 연습) */
export const PACE_SENTENCES: string[] = [
  '안녕하세요. 저는 맡은 일을 끝까지 해내는 지원자입니다.',
  '이 경험을 통해 문제를 먼저 정의하는 습관을 갖게 되었습니다.',
  '입사하면 첫 석 달 동안 팀의 일하는 방식을 빠르게 익히겠습니다.',
];

// ───────── 알림 예약 ─────────

/** 면접 날 저녁 "받은 질문 적어 두기"를 바로 여는 주소 (목표 ⑤ 면접 보기의 복기 칸) */
export const debriefHref = (goalId: string) => `#/goal/${goalId}/interview/debrief`;

/**
 * 복기 알림을 눌러 들어왔을 때 미리 채워 둘 날짜와 전형. 오늘까지 본 면접 중 가장 최근 것
 * (목표의 면접 날짜와 전형 일정의 면접 모두). 없으면 오늘.
 */
export function recentInterviewFor(goal: Pick<Goal, 'interviewDate' | 'interviewRound' | 'schedule'>, today = localDay()): { date: string; round: InterviewRound } {
  const fallback: InterviewRound = goal.interviewRound ?? '1차 면접';
  const roundOf = (kind: GoalEventKind): InterviewRound => (kind === '최종 면접' ? '임원 면접' : kind === '1차 면접' || kind === '2차 면접' ? kind : fallback);
  const seen = [
    ...(goal.interviewDate ? [{ date: goal.interviewDate, round: fallback }] : []),
    ...(goal.schedule ?? []).filter((e) => e.kind.includes('면접')).map((e) => ({ date: e.date, round: roundOf(e.kind) })),
  ].filter((x) => x.date && x.date <= today);
  return seen.sort((a, b) => b.date.localeCompare(a.date))[0] ?? { date: today, round: fallback };
}

/**
 * 면접 날 복기 알림 시각. 결과가 나오기 전, 집에 가는 길쯤에 한 번.
 * - 시작 시각을 알면 2시간 30분 뒤 (면접이 늦게 끝나도 밤 10시는 넘기지 않되, 시작 1시간 뒤보다 이르지 않게)
 * - 모르면 저녁 7시
 */
export function debriefReminderAt(date: string, time?: string | null): Date {
  const [y, m, d] = date.split('-').map(Number);
  const hm = time?.match(/^(\d{1,2}):(\d{2})$/);
  if (!hm) return new Date(y, m - 1, d, 19, 0);
  const start = new Date(y, m - 1, d, Number(hm[1]), Number(hm[2]));
  const late = new Date(y, m - 1, d, 22, 0);
  const at = new Date(start.getTime() + 150 * 60000);
  return at > late ? new Date(Math.max(late.getTime(), start.getTime() + 60 * 60000)) : at;
}

export interface ReminderPlan {
  id: string;
  at: string;
  title: string;
  body: string;
  url: string;
  /** 이 시각이 지나면 소용없는 알림(마감 당일, 면접 직전). 알림이 오지 않는 시간대에 걸리면 미루지 않고 앞당긴다 */
  latest?: string;
}

/**
 * 면접 일정과 연습 시간으로 앞으로 일주일 안의 알림을 계산한다.
 * 면접 전날 밤 핵심 카드, 면접 90분 전 워밍업, 면접 끝난 뒤 복기, 매일 3분 면접.
 */
/**
 * 예약할 알림. 면접, 전형, 서류 마감 같은 한 번뿐인 알림은 days일(기본 60일) 앞까지 미리 예약한다
 * (앱을 한동안 열지 않아도 알림이 오게). 매일 알림은 dailyDays일 치만 (기기가 되풀이 알림을 따로 걸면 0).
 */
export function planReminders(goals: Goal[], opts: { dailyTime?: string | null; days?: number; dailyDays?: number }, now = new Date()): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  const week = now.getTime() + (opts.days ?? 60) * 86400000;
  const at = (date: string, time: string, addMin = 0) => {
    const d = new Date(`${date}T${time}:00`);
    d.setMinutes(d.getMinutes() + addMin);
    return d;
  };
  const push = (id: string, d: Date, copy: NotifyCopy, url: string, latest?: Date) => {
    if (d.getTime() > now.getTime() && d.getTime() < week) out.push({ id, at: d.toISOString(), title: copy.title, body: copy.body, url, ...(latest ? { latest: latest.toISOString() } : {}) });
  };
  for (const g of goals) {
    // 서류 마감: 3일 전, 전날 저녁, 당일 아침 (지원 표시를 하면 그만 알린다)
    const deadline = g.posting?.deadline;
    if (deadline && !g.application && !g.interviewDate) {
      const url = `/#/goal/${g.id}`;
      push(`doc3-${g.id}`, at(deadline, '20:00', -3 * 24 * 60), deadlineCopy(g.company, 3, `doc3-${g.id}`), url);
      push(`doc1-${g.id}`, at(deadline, '20:00', -24 * 60), deadlineCopy(g.company, 1, `doc1-${g.id}`), url);
      push(`doc0-${g.id}`, at(deadline, '09:00'), deadlineCopy(g.company, 0, `doc0-${g.id}`), url, at(deadline, deadlineTimeOf(g.posting!) ?? '23:59', -60));
    }
    // 다른 전형: 전날 밤과 시작 90분 전
    for (const e of g.schedule ?? []) {
      const name = eventName(e);
      const url = eventHref(g, e).replace(/^#/, '/#');
      // 과제 기간 체크포인트를 켠 과제는 전날 밤과 직전 알림 대신 체크포인트만 (하루 한 번까지)
      if (isTaskEvent(e) && e.task?.start) {
        for (const r of taskReminders(g.company, e, url, now)) {
          const d = new Date(r.at);
          if (d.getTime() > now.getTime() && d.getTime() < week) out.push(r);
        }
        continue;
      }
      push(`ev-eve-${e.id}`, at(e.date, '21:00', -24 * 60), eventCopy(g.company, name, e.kind.includes('검사'), 'eve', `ev-eve-${e.id}`), url);
      push(`ev-warm-${e.id}`, at(e.date, e.time || '10:00', -90), eventCopy(g.company, name, e.kind.includes('검사'), 'warm', `ev-warm-${e.id}`), url, at(e.date, e.time || '10:00', -10));
    }
    if (!g.interviewDate) continue;
    const time = g.interviewTime || '10:00';
    const url = `/#/goal/${g.id}`;
    const eve = at(g.interviewDate, '21:00', -24 * 60);
    push(`eve-${g.id}`, eve, interviewCopy(g.company, 'eve', `eve-${g.id}`), url);
    // 면접 90분 전: 가는 길에 하는 아침 10분 연습으로 바로 연다 (morningTen.ts의 morningHref와 같은 주소)
    push(`warm-${g.id}`, at(g.interviewDate, time, -90), interviewCopy(g.company, 'warm', `warm-${g.id}`), `/#/morning/${g.id}`, at(g.interviewDate, time, -10));
    if (!(g.debriefs ?? []).some((d) => d.date >= g.interviewDate)) {
      push(`debrief-${g.id}`, debriefReminderAt(g.interviewDate, g.interviewTime), interviewCopy(g.company, 'debrief', `debrief-${g.id}`), `/${debriefHref(g.id)}`);
    }
  }
  // 전형 일정에 따로 넣은 면접도 그날 저녁 한 번 (목표의 면접 날짜와 같은 날이면 위에서 이미 알렸다)
  for (const g of goals) {
    for (const e of g.schedule ?? []) {
      if (!e.kind.includes('면접') || e.date === g.interviewDate || (g.debriefs ?? []).some((d) => d.date >= e.date)) continue;
      push(`debrief-ev-${e.id}`, debriefReminderAt(e.date, e.time), interviewCopy(g.company, 'debrief', `debrief-ev-${e.id}`), `/${debriefHref(g.id)}`);
    }
  }
  if (opts.dailyTime) {
    for (let k = 0; k < (opts.dailyDays ?? 7); k++) {
      const day = localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + k));
      push(`daily-${day}`, at(day, opts.dailyTime), dailyCopy(at(day, opts.dailyTime)), '/#/practice');
    }
  }
  // 서류 냈는지, 결과 나왔는지, 면접 날짜와 결과를 묻는 알림
  for (const r of stageReminders(goals, now)) if (Date.parse(r.at) < week) out.push(r);
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ───────── 3단계: D-day 모드 ─────────

export interface DdayStep {
  offset: number; // 면접까지 남은 날 (7, 5, 3, 2, 1, 0)
  title: string;
  detail: string;
  action: 'research' | 'answers' | 'deep' | 'doc' | 'eve' | 'rehearsal' | 'warmup';
  done: boolean;
}

export interface DdayPlanOptions {
  /**
   * 이 목표로 당일 아침 10분을 끝낸 때. 아침 10분은 답을 기록으로 남기지 않아서 화면이 따로 넘겨 준다.
   * 날짜('2026-10-16', localDay())나 시각(ISO) 어느 쪽이든 된다
   */
  warmupDone?: string[];
}

/** 당일 아침 워밍업으로 한 면접인지 (아침 10분은 m1부터, 옛 워밍업은 w1부터 묻는다) */
/** 본 질문(꼬리질문 빼고) 몇 개 중 몇 개에 답했는지 */
export function mainAnswered(s: Pick<InterviewSession, 'questions' | 'answers'>): { answered: number; total: number } {
  const mains = s.questions.filter((q) => !q.id.includes('-f'));
  const said = new Set(s.answers.filter((a) => a.transcript.trim()).map((a) => a.questionId));
  return { answered: mains.filter((q) => said.has(q.id)).length, total: mains.length };
}

/**
 * 면접관 판정을 내릴 만큼 답했는지. 본 질문의 절반 넘게, 그리고 셋 이상(질문이 셋보다 적으면 전부).
 * 한두 개 답하고 그만둔 면접에 합격, 불합격 도장을 찍지 않는다
 */
export function verdictReady(s: Pick<InterviewSession, 'questions' | 'answers'>): boolean {
  const { answered, total } = mainAnswered(s);
  if (!total) return false;
  return answered >= Math.min(3, total) && answered * 2 > total;
}

export function isWarmupSession(s: Pick<InterviewSession, 'questions'>): boolean {
  const id = s.questions[0]?.id ?? '';
  return id === 'w1' || /^m\d/.test(id);
}

/**
 * 면접일을 거꾸로 세어 날마다 할 일 하나. 이미 해 둔 건 기록을 보고 끝난 것으로 표시한다.
 */
export function ddayPlan(goal: Goal, sessions: InterviewSession[], today = new Date(), opts: DdayPlanOptions = {}): { daysLeft: number; steps: DdayStep[]; todayStep: DdayStep | null } | null {
  if (!goal.interviewDate) return null;
  const day = (iso: string) => daysUntil(iso, today);
  const daysLeft = day(goal.interviewDate);
  if (daysLeft < 0) return { daysLeft, steps: [], todayStep: null };
  const mine = goalSessions(sessions, goal.id).filter((s) => s.answers.length);
  const asDay = (x: string) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : localDay(x));
  const warmedUp =
    mine.some((s) => isWarmupSession(s) && day(localDay(s.createdAt)) === 0) ||
    (opts.warmupDone ?? []).some((x) => !!x && !Number.isNaN(Date.parse(x)) && day(asDay(x)) === 0);
  const all: DdayStep[] = [
    { offset: 7, title: '회사가 찾는 모습 다시 보기', detail: '인재상과 공고 요건을 한 번 더 읽어요.', action: 'research', done: !!goal.research && !!goal.roadmap },
    { offset: 5, title: '내 답변 만들기', detail: '자기소개와 지원 동기를 이 회사에 맞춰요.', action: 'answers', done: !!goal.answers?.intro60 && !!goal.answers?.motivation },
    { offset: 3, title: '꼬리를 무는 면접관과 연습', detail: '가장 깐깐한 면접관으로 한 번 해 봐요.', action: 'deep', done: mine.some((s) => s.target.interviewerStyle === 'deep') },
    { offset: 2, title: '자소서에서 나올 질문 대비', detail: '서류 문장마다 나올 꼬리질문을 확인해요.', action: 'doc', done: !!goal.docFollowUps?.length },
    // 전날은 30분 연습 하나 (회사 질문 다섯 개에 답하고 가장 아쉬운 하나를 다시). 핵심 카드와 역질문은 연습 뒤에 훑는다
    { offset: 1, title: '면접 연습 30분', detail: '질문 다섯 개에 답하고 가장 아쉬운 하나를 다시 답해요. 자기 전엔 핵심 카드만 훑어요.', action: 'rehearsal', done: goalSessions(sessions, goal.id).some((s) => s.rehearsal?.step === 'done') },
    { offset: 0, title: '아침 10분 연습', detail: '가는 길에 이어폰으로 질문 세 개에 답하고, 준비한 것을 다시 들어요.', action: 'warmup', done: warmedUp },
  ];
  const steps = all.filter((s) => s.offset <= Math.max(7, daysLeft));
  // 오늘 할 일: 남은 날보다 같거나 큰 단계 중 아직 안 한 가장 이른 것
  // 면접 당일에는 밀린 준비 대신 워밍업만 (그날 할 수 있는 일)
  // 전날과 당일은 그날의 단계부터 (전날엔 30분 연습, 당일엔 워밍업). 그 전에는 밀린 일 중 가장 이른 것
  const own = daysLeft <= 1 ? steps.find((s) => s.offset === daysLeft && (!s.done || daysLeft === 0)) : undefined;
  const todayStep = own ?? (daysLeft === 0 ? null : (steps.filter((s) => s.offset >= daysLeft && !s.done).sort((a, b) => b.offset - a.offset)[0] ?? null));
  return { daysLeft, steps, todayStep };
}

export interface MockPlan {
  format: NonNullable<InterviewTarget['format']> | 'debate';
  style: NonNullable<InterviewTarget['interviewerStyle']>;
  type: InterviewTarget['interviewType'];
  /** 세 갈래 중 무엇을 중심으로: 인재상, 직무, 내 서류. null이면 세 갈래를 섞어 골고루 (기본) */
  focus: MockFocus | null;
  count: number;
  /** 항목마다 왜 이렇게 골랐는지 한 줄 */
  reasons: { format: string; style: string; focus: string };
}

/** 세 갈래와 질문 종류: 인재상은 인성, 직무는 직무 질문, 내 서류는 섞어서 */
export const FOCUS_TYPE: Record<MockFocus, InterviewTarget['interviewType']> = { talent: 'personality', role: 'technical', resume: 'mixed' };

const TECH_ROLE = /개발|엔지니어|engineer|developer|데이터|분석|디자이너|designer|연구|R&D|QA|보안|인프라|백엔드|프론트|서버|클라이언트|머신러닝|AI/i;

/**
 * 모의면접 방식 자동 추천. 공고와 전형 일정에서 면접 형식을 읽고,
 * 이 회사로 연습한 횟수와 면접까지 남은 날로 면접관과 질문 수를 정한다.
 */
export function recommendMock(goal: Goal, sessions: InterviewSession[], today = new Date()): MockPlan {
  const text = `${goal.postingText}\n${goal.extraNotes}\n${(goal.schedule ?? []).map((e) => e.label ?? '').join('\n')}`;
  // 모의면접만 센다 (한 문항짜리 답변 연습과 당일 워밍업은 빼고)
  const done = goalSessions(sessions, goal.id).filter((s) => s.answers.length > 0 && s.questions.length >= 3 && !isWarmupSession(s));
  const left = goal.interviewDate ? daysUntil(goal.interviewDate, today) : null;
  const soon = left !== null && left >= 0 && left <= 3;
  const reasons = { format: '', style: '', focus: '' };

  let format: MockPlan['format'] = 'one';
  // 다음 면접 종류를 AI 면접으로 적어 뒀으면 그 형식 그대로 (준비 시간과 답 시간을 정확히 재는 연습)
  if (goal.interviewFormat === 'AI 면접') {
    format = 'ai';
    reasons.format = '다음 면접이 AI 면접이라 준비 30초, 답 60~90초로 정확히 재며 연습해요.';
  } else if (/토론\s?면접|집단\s?토론|그룹\s?토의/.test(text)) {
    format = 'debate';
    reasons.format = '공고에 토론 면접이 있어서 토론으로 연습해요.';
  } else if (/PT\s?면접|프레젠테이션|발표\s?면접/i.test(text)) {
    format = 'pt';
    reasons.format = '공고에 PT 면접이 있어서 발표로 연습해요.';
  } else if (
    /임원\s?면접/.test(text) ||
    (goal.schedule ?? []).some((e) => e.kind === '최종 면접' && daysUntil(e.date, today) >= 0) ||
    // 2차, 최종 면접은 거의 모든 공고에 있어서, 한 번 연습해 본 뒤에만 임원면접으로 넘어간다
    (done.length > 0 && (/(2차|최종)\s?면접/.test(text) || (goal.schedule ?? []).some((e) => e.kind === '2차 면접' && daysUntil(e.date, today) >= 0)))
  ) {
    format = 'exec';
    reasons.format = /임원\s?면접/.test(text) ? '공고에 임원면접이 있어서 회사 사업을 묻는 임원면접으로 연습해요.' : '다음은 임원이 회사 사업을 묻는 자리라 임원면접으로 연습해요.';
  } else if (/다대일|패널\s?면접/.test(text)) {
    format = 'panel';
    reasons.format = '임원 면접처럼 여러 명이 묻는 자리라 다대일로 연습해요.';
  } else {
    reasons.format = '가장 흔한 1:1 면접으로 연습해요.';
  }

  let style: MockPlan['style'];
  if (soon) {
    style = 'poker';
    reasons.style = `면접이 ${left === 0 ? '오늘이라' : `${left}일 남아서`} 실전처럼 무표정한 면접관이 맡아요.`;
  } else if (done.length === 0) {
    style = 'warm';
    reasons.style = '이 회사로 처음 연습하니까 다정한 면접관부터 시작해요.';
  } else if (!done.some((s) => s.target.interviewerStyle === 'deep')) {
    style = 'deep';
    reasons.style = '한 번 해 봤으니 이번엔 꼬리를 무는 면접관으로 깊이 파고들어요.';
  } else {
    style = 'poker';
    reasons.style = '깐깐한 질문도 해 봤으니 반응 없는 면접관 앞에서 버텨 봐요.';
  }

  let type: MockPlan['type'] = 'mixed';
  if (/인성\s?면접/.test(text) && !/(기술|직무)\s?면접/.test(text)) type = 'personality';
  else if (goal.interviewFormat === '기술 면접' || (/(기술|직무)\s?면접/.test(text) && !/인성\s?면접/.test(text))) type = 'technical';
  else if (done.length > 0 && TECH_ROLE.test(goal.role) && !done.some((s) => s.target.interviewType === 'technical')) type = 'technical';

  // AI 면접은 자기소개, 상황 판단, 가치관 고르기가 다 들어가게 다섯 개부터
  const count = format === 'ai' ? (soon ? 7 : 5) : soon ? 7 : done.length === 0 ? 3 : 5;
  if (format === 'ai') type = 'personality';

  // 세 갈래: 공고가 인성이나 직무 면접을 밝혔으면 그쪽, 아니면 실제 면접처럼 서류, 직무, 인재상을 섞어 골고루
  let focus: MockFocus | null = null;
  if (type === 'personality') {
    focus = 'talent';
    reasons.focus = '인성 면접이라 회사 인재상으로 사람을 보는 질문을 받아요.';
  } else if (type === 'technical') {
    focus = 'role';
    reasons.focus = '직무 면접이라 공고의 일을 해 봤는지 묻는 질문을 받아요.';
  } else {
    reasons.focus = `실제 면접처럼 내 서류, ${goal.role} 일, ${goal.company} 인재상을 섞어서 물어요.`;
  }
  return { format, style, type, focus, count, reasons };
}

// ───────── 3단계: 지원 결과 돌아보기 ─────────

export interface GoalOutcome {
  goal: Goal;
  outcome: Debrief['outcome'] | 'none';
  round: InterviewRound | null;
  practice: { sessions: number; delivery: number; content: number; fit: number; questsDone: number };
}

/** 회사마다 결과와, 그 면접 전까지 한 연습을 묶는다 */
export function outcomesByGoal(goals: Goal[], sessions: InterviewSession[], quests: Quest[]): GoalOutcome[] {
  return goals.map((goal) => {
    const last = (goal.debriefs ?? []).slice().sort((a, b) => b.date.localeCompare(a.date))[0];
    // 날짜를 비워 두면 빈 문자열이라 ??로는 기본값이 안 된다
    const until = last?.date || goal.interviewDate || '9999';
    const before = goalSessions(sessions, goal.id).filter((s) => s.answers.length && localDay(s.createdAt) <= until);
    const answers = before.flatMap((s) => s.answers);
    const rated = answers.flatMap((a) => trustedFeedback(a) ?? []);
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
    return {
      goal,
      outcome: last?.outcome ?? 'none',
      round: last?.round ?? null,
      practice: {
        sessions: before.length,
        delivery: avg(answers.filter(deliveryCounts).map((a) => a.metrics.deliveryScore)),
        content: avg(rated.map((f) => f.contentScore)),
        fit: avg(rated.map((f) => f.fitScore)),
        questsDone: quests.filter((q) => q.goalId === goal.id && q.status === 'done' && (!q.doneAt || localDay(q.doneAt) <= until)).length,
      },
    };
  });
}

/**
 * 붙은 면접과 떨어진 면접 전의 연습을 비교한다. 양쪽 결과가 두 개 이상씩 쌓였을 때만 비교하고,
 * 그 전에는 비교하지 않는다(적은 기록으로 단정하지 않기).
 */
export function compareOutcomes(list: GoalOutcome[]): { ready: boolean; pass?: GoalOutcome['practice']; fail?: GoalOutcome['practice']; need: number } {
  const pass = list.filter((x) => x.outcome === 'pass');
  const fail = list.filter((x) => x.outcome === 'fail');
  const need = Math.max(0, 2 - pass.length) + Math.max(0, 2 - fail.length);
  if (pass.length < 2 || fail.length < 2) return { ready: false, need };
  const mean = (xs: GoalOutcome[]) => {
    const keys = ['sessions', 'delivery', 'content', 'fit', 'questsDone'] as const;
    return Object.fromEntries(keys.map((k) => [k, Math.round((xs.reduce((s, x) => s + x.practice[k], 0) / xs.length) * 10) / 10])) as GoalOutcome['practice'];
  };
  return { ready: true, pass: mean(pass), fail: mean(fail), need: 0 };
}
