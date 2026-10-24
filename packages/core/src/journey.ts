import type { CompanyInsight, InterviewQuestion, RoadmapPlan } from './schemas.ts';
import type { AnswerRecord, Experience, InterviewSession } from './types.ts';

/**
 * 성장 여정의 핵심 고리: 목표 → 갭 → 퀘스트 → 경험 카드 → 면접 → 약점 지도.
 * 이 파일의 계산은 모두 결정적이며 AI 없이 동작한다(성장 지표는 측정값에서만 나온다).
 */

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
}

export interface Goal {
  id: string;
  company: string;
  role: string;
  postingText: string;
  extraNotes: string;
  interviewDate: string;
  createdAt: string;
  research?: CompanyInsight;
  roadmap?: Roadmap;
  reverseQuestions?: { question: string; why: string; picked: boolean }[];
  /** 회사별 답변 버전 (자기소개 30초/1분/2분, 지원 동기) */
  answers?: Partial<Record<AnswerKind, { text: string; keywords: string[]; updatedAt: string }>>;
  docFollowUps?: { sentence: string; question: string; prepare: string }[];
  debriefs?: Debrief[];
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
  const fromDebrief = (goal.debriefs ?? []).flatMap((d) => d.questions.map((q) => q.text));
  const fromPractice = sessions.filter((s) => s.goalId === goal.id).flatMap((s) => s.questions.filter((q) => q.category !== 'intro').map((q) => q.text));
  const fromResearch = (goal.research?.pastQuestions ?? []).map((q) => q.question);
  const expected = Array.from(new Set([...fromDebrief, ...fromResearch, ...fromPractice])).slice(0, 5);
  const watchOuts = topWeaknesses(weakness, 3).map((w) => practiceQuestFor(w).why);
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
}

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

/** AI 로드맵 결과를 저장 형태로 바꾸며 필수/권장 라벨과 카드 연결을 검증한다 */
export function finalizeRoadmap(
  plan: RoadmapPlan,
  goal: Pick<Goal, 'id' | 'postingText'>,
  cards: Experience[],
  makeId: () => string,
  now = new Date().toISOString(),
): { roadmap: Roadmap; quests: Quest[] } {
  const reqTier = new Map<string, { tier: QuestTier; quote: string | null; kind: 'requirement' | 'trait' }>();
  for (const r of plan.requirements) {
    const ok = quoteInPosting(r.sourceQuote, goal.postingText);
    reqTier.set(r.text, { tier: ok ? 'required' : 'recommended', quote: ok ? r.sourceQuote : null, kind: r.kind });
  }
  const byTitle = new Map(cards.map((c) => [norm(c.title), c.id]));
  const gaps: GapItem[] = plan.requirements.map((r) => {
    const g = plan.gaps.find((x) => x.target === r.text);
    const meta = reqTier.get(r.text)!;
    const cardIds = (g?.cardTitles ?? []).map((t) => byTitle.get(norm(t))).filter((x): x is string => !!x);
    // 카드가 하나도 연결되지 않았는데 covered라고 하면 weak로 낮춘다
    const coverage = g ? (g.coverage === 'covered' && cardIds.length === 0 ? 'weak' : g.coverage) : 'none';
    return { target: r.text, meaning: r.meaning ?? '', kind: meta.kind, tier: meta.tier, sourceQuote: meta.quote, coverage, cardIds, comment: g?.comment ?? '' };
  });
  const quests: Quest[] = plan.quests.map((q) => {
    const verified = quoteInPosting(q.sourceQuote, goal.postingText);
    return {
      id: makeId(),
      goalId: goal.id,
      title: q.title,
      why: q.why,
      doneWhen: q.doneWhen,
      round: q.round,
      tier: verified ? 'required' : 'recommended',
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

/** 제출 결과를 공고 해독 갭에 반영한다. 결과가 담긴 카드면 채움, 아니면 조금 약함 */
export function applyQuestToGaps(roadmap: Roadmap, quest: Quest, card?: Experience): Roadmap {
  return {
    ...roadmap,
    gaps: roadmap.gaps.map((g) => {
      if (g.target !== quest.target) return g;
      const cardIds = card && !g.cardIds.includes(card.id) ? [...g.cardIds, card.id] : g.cardIds;
      const strong = quest.submission?.kind === 'cert' || !!card?.result;
      const coverage = strong ? 'covered' : g.coverage === 'none' ? 'weak' : g.coverage;
      return { ...g, cardIds, coverage };
    }),
  };
}

// ───────── 약점 지도 ─────────

export interface WeaknessItem {
  key: string;
  kind: 'speech' | 'trait' | 'content' | 'consistency';
  label: string;
  /** 최근 관측에서 문제가 있었던 비율 기반 0~100 */
  severity: number;
  hits: number;
  seen: number;
  lastSeen: string;
  history: { at: string; hit: boolean }[];
}

export type WeaknessMap = Record<string, WeaknessItem>;

interface Observation {
  key: string;
  kind: WeaknessItem['kind'];
  label: string;
  hit: boolean;
}

/** 답변 하나에서 약점 관측값을 뽑는다. 문제 없음(hit=false)도 기록해야 개선이 반영된다 */
export function observeAnswer(a: AnswerRecord): Observation[] {
  const m = a.metrics;
  const obs: Observation[] = [
    { key: 'speech:filler', kind: 'speech', label: '"음", "어" 같은 말버릇', hit: m.fillerPerMin >= 3 },
    { key: 'speech:overtime', kind: 'speech', label: '답변 시간 초과', hit: m.timeStatus === 'over' },
    { key: 'speech:short', kind: 'speech', label: '너무 짧은 답변', hit: m.timeStatus === 'too-short' },
    { key: 'speech:pause', kind: 'speech', label: '말이 길게 끊김', hit: m.longPauses > 0 },
    { key: 'speech:hedge', kind: 'speech', label: '"~것 같습니다" 같은 흐린 말끝', hit: m.hedgeCount >= 2 },
  ];
  const fb = a.feedback;
  if (fb) {
    obs.push({ key: 'content:result', kind: 'content', label: '결과를 말하지 않음', hit: !fb.structure.hasResult });
    obs.push({ key: 'content:action', kind: 'content', label: '내가 한 행동이 드러나지 않음', hit: !fb.structure.hasAction });
    obs.push({ key: 'consistency', kind: 'consistency', label: '서류와 다른 답변', hit: fb.consistencyIssues.length > 0 });
    for (const t of fb.traitFit) {
      obs.push({ key: `trait:${t.trait}`, kind: 'trait', label: `${t.trait} 보여주기`, hit: t.level === 'missing' || t.level === 'conflict' });
    }
  }
  return obs;
}

const WINDOW = 8;

export function updateWeaknessMap(map: WeaknessMap, answers: AnswerRecord[], at = new Date().toISOString()): WeaknessMap {
  const next: WeaknessMap = { ...map };
  for (const a of answers) {
    for (const o of observeAnswer(a)) {
      const prev = next[o.key] ?? { key: o.key, kind: o.kind, label: o.label, severity: 0, hits: 0, seen: 0, lastSeen: at, history: [] };
      const history = [...prev.history, { at, hit: o.hit }].slice(-WINDOW);
      const recentHits = history.filter((h) => h.hit).length;
      next[o.key] = {
        ...prev,
        label: o.label,
        hits: prev.hits + (o.hit ? 1 : 0),
        seen: prev.seen + 1,
        lastSeen: o.hit ? at : prev.lastSeen,
        history,
        severity: Math.round((recentHits / history.length) * 100),
      };
    }
  }
  return next;
}

export function topWeaknesses(map: WeaknessMap, n = 5): WeaknessItem[] {
  return Object.values(map)
    .filter((w) => w.severity >= 34 && w.hits > 0)
    .sort((a, b) => b.severity - a.severity || b.hits - a.hits)
    .slice(0, n);
}

/** 약점에서 바로 만들 수 있는 연습 퀘스트 (AI 없이) */
export function practiceQuestFor(w: WeaknessItem): Pick<Quest, 'title' | 'why' | 'category' | 'effort' | 'target' | 'doneWhen'> {
  const base = { category: 'practice' as const, effort: '10분', target: w.label, doneWhen: '이 과제를 담은 뒤 모의면접 한 번 하기' };
  switch (w.key) {
    case 'speech:filler':
      return { ...base, title: '필러워드 없이 1분 자기소개 3번', why: '생각할 때 "음" 대신 1초 쉬는 습관을 들이면 답변이 훨씬 단단하게 들려요.' };
    case 'speech:overtime':
      return { ...base, title: '결론 먼저 말하기: 90초 안에 경험 답변 2개', why: '첫 문장에 결론을 두면 시간 안에 핵심을 전할 수 있어요.' };
    case 'speech:short':
      return { ...base, title: '경험 답변을 상황-행동-결과로 60초 이상 말하기', why: '구체적인 장면이 들어가야 면접관이 나를 판단할 수 있어요.' };
    case 'speech:pause':
      return { ...base, title: '대표 경험 3개를 키워드로 정리하고 소리 내어 말하기', why: '꺼낼 이야기가 정리돼 있으면 말이 끊기지 않아요.' };
    case 'speech:hedge':
      return { ...base, title: '"~했습니다"로 끝맺는 답변 연습', why: '단정한 말끝이 자신감 있게 들려요.' };
    case 'content:result':
      return { ...base, title: '경험 카드마다 결과 한 줄 채우기', why: '무엇이 달라졌는지 말해야 경험이 성과로 들려요.' };
    case 'content:action':
      return { ...base, title: '"제가 한 일" 중심으로 경험 다시 말하기', why: '팀 이야기보다 내 판단과 행동이 보여야 해요.' };
    case 'consistency':
      return { ...base, title: '서류와 답변 사실관계 맞추기', why: '기간과 역할, 숫자를 서류와 똑같이 말할 수 있게 정리해요.' };
    default:
      return { ...base, category: 'experience', effort: '1주', doneWhen: '어떤 일을 했는지 적은 글이나 링크', title: `${w.label.replace(/ 보여주기$/, '')} 보여 줄 경험 만들기`, why: '이 역량을 보여줄 경험 카드가 있으면 답변이 훨씬 설득력 있어요.' };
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
}

function firstAttempts(s: InterviewSession): AnswerRecord[] {
  return s.answers.filter((a, i, arr) => arr.findIndex((b) => b.questionId === a.questionId) === i);
}

function cardScore(c: Experience): number {
  let s = 6;
  if (c.situation) s += 2;
  if (c.action) s += 3;
  if (c.result) s += 3;
  if (/\d/.test(c.result)) s += 2;
  return s;
}

/**
 * 능력치는 모두 실제 기록에서 계산한다. 접속·클릭으로는 오르지 않는다.
 * asOf를 주면 그 시점까지의 기록만으로 계산해 "어제의 나"와 비교할 수 있다.
 */
export function computeGrowth(input: GrowthInput, asOf?: string): GrowthStats {
  const cutoff = asOf ? Date.parse(asOf) : Infinity;
  const before = (iso?: string) => !iso || Date.parse(iso) <= cutoff;

  const sessions = input.sessions.filter((s) => s.answers.length > 0 && before(s.createdAt)).slice(0, 3);
  const answers = sessions.flatMap(firstAttempts);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

  const speaking = Math.round(avg(answers.map((a) => a.metrics.deliveryScore)));
  const fit = Math.round(avg(answers.filter((a) => a.feedback).map((a) => a.feedback!.fitScore)));
  const cards = input.cards.filter((c) => before(c.createdAt));
  const experience = Math.min(100, cards.reduce((s, c) => s + cardScore(c), 0));
  // 결과물을 낸 퀘스트만 실행력에 들어간다 ("했어요" 체크만으로는 오르지 않음)
  const done = input.quests.filter((q) => q.status === 'done' && q.submission && before(q.doneAt));
  const execution = Math.min(100, done.reduce((s, q) => s + (q.tier === 'required' ? 20 : 12) + (q.cardId ? 5 : 0), 0));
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

export function growthLevel(s: GrowthStats): GrowthLevel {
  const total = s.speaking + s.fit + s.experience + s.execution;
  let stage = 0;
  for (let i = 0; i < STAGE_AT.length; i++) if (total >= STAGE_AT[i]) stage = i;
  const next = STAGE_AT[stage + 1];
  return {
    level: Math.floor(total / 20) + 1,
    stage: stage as GrowthLevel['stage'],
    stageName: STAGES[stage],
    total,
    toNext: next ? next - total : 0,
  };
}

// ───────── 오늘 할 일 ─────────

export interface TodayTask {
  kind: 'profile' | 'discovery' | 'goal' | 'research' | 'roadmap' | 'quest' | 'interview' | 'practice' | 'debrief' | 'daily';
  title: string;
  detail: string;
  href: string;
}

export function todayTasks(args: { goals: Goal[]; cards: Experience[]; quests: Quest[]; sessions: InterviewSession[]; weakness: WeaknessMap }): TodayTask[] {
  const { goals, cards, quests, sessions, weakness } = args;
  const tasks: TodayTask[] = [];
  if (cards.length < 2) tasks.push({ kind: 'discovery', title: '대화로 경험 찾기', detail: '대화하듯 답하면 면접에서 꺼낼 경험 카드가 만들어져요.', href: '#/me/discover' });
  if (!goals.length) tasks.push({ kind: 'goal', title: '목표 회사 정하기', detail: '회사와 직무를 정하면 여정이 시작돼요.', href: '#/goal/new' });
  for (const g of goals) {
    if (!g.research) tasks.push({ kind: 'research', title: `${g.company} 인재상 알아보기`, detail: '면접 질문과 준비 과제가 이 회사에 맞춰져요.', href: `#/goal/${g.id}` });
    else if (!g.roadmap) tasks.push({ kind: 'roadmap', title: `${g.company} 로드맵 받기`, detail: '내 경험과 비교해 채울 과제를 제안해요.', href: `#/goal/${g.id}` });
    const active = quests.filter((q) => q.goalId === g.id && q.status === 'accepted');
    for (const q of active.slice(0, 2)) tasks.push({ kind: 'quest', title: q.title, detail: `${g.company} ${q.tier === 'required' ? '필수 과제' : '준비 과제'}`, href: `#/goal/${g.id}` });
    if (g.research && !sessions.some((s) => s.goalId === g.id && s.answers.length)) {
      tasks.push({ kind: 'interview', title: `${g.company} 첫 모의면접`, detail: '지금 실력을 재 두면 성장이 보여요.', href: `#/goal/${g.id}` });
    }
  }
  // 면접 날이 지났는데 복기가 없으면 먼저 권한다
  const today = new Date().toISOString().slice(0, 10);
  for (const g of goals) {
    if (g.interviewDate && g.interviewDate <= today && !(g.debriefs ?? []).some((d) => d.date >= g.interviewDate)) {
      tasks.unshift({ kind: 'debrief', title: `${g.company} 면접 어땠어요?`, detail: '받은 질문을 적어 두면 다음 면접에서 똑같이 아쉬워하지 않아요.', href: `#/goal/${g.id}` });
    }
  }
  if (sessions.some((s) => s.answers.length)) tasks.push({ kind: 'daily', title: '오늘의 3분 면접', detail: '하루 한 문제로 감을 유지해요.', href: '#/practice' });
  const w = topWeaknesses(weakness, 1)[0];
  if (w) tasks.push({ kind: 'practice', title: practiceQuestFor(w).title, detail: `약점: ${w.label}`, href: goals[0] ? `#/goal/${goals[0].id}` : '#/goal/new' });
  return tasks.slice(0, 5);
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
  'content:result': ['성과를 냈던 경험과 그 결과를 말해 주세요.', '무언가를 개선해 본 경험이 있나요?'],
  'content:action': ['팀 프로젝트에서 내가 직접 한 일을 말해 주세요.', '갈등이 생겼을 때 내가 한 행동을 말해 주세요.'],
  consistency: ['이력서에 쓴 경험 하나를 골라 자세히 설명해 주세요.'],
  default: ['1분 자기소개 부탁드립니다.', '최근에 새로 배운 것이 있나요?', '실패했던 경험과 거기서 배운 점을 말해 주세요.', '동료와 의견이 달랐던 경험을 말해 주세요.'],
};

/**
 * 오늘의 3분 면접 질문 하나.
 * 지난 답변 중 점수가 낮았던 질문을 1일, 3일, 7일 간격으로 다시 내고, 없으면 약점 지도에 맞는 질문을 고른다.
 */
export function dailyQuestion(sessions: InterviewSession[], weakness: WeaknessMap, today = new Date()): { question: InterviewQuestion; reason: string } {
  const dayMs = 86400000;
  const answered = sessions.flatMap((s) => s.answers.map((a) => ({ a, at: Date.parse(s.createdAt) })));
  const due = answered
    .filter(({ a, at }) => {
      const score = a.feedback?.contentScore ?? a.metrics.deliveryScore;
      const days = Math.floor((today.getTime() - at) / dayMs);
      return score < 70 && [1, 3, 7].includes(days);
    })
    .sort((x, y) => (x.a.feedback?.contentScore ?? 50) - (y.a.feedback?.contentScore ?? 50))[0];
  if (due) {
    return {
      question: { ...due.a.question, id: 'daily', timeLimitSec: Math.min(90, due.a.question.timeLimitSec), basis: '전에 아쉬웠던 질문이라 다시 물어봐요', askedBy: null },
      reason: '전에 아쉬웠던 질문을 다시 풀어 봐요',
    };
  }
  const top = topWeaknesses(weakness, 1)[0];
  const pool = DAILY_BANK[top?.key ?? 'default'] ?? DAILY_BANK.default;
  const seed = Math.floor(today.getTime() / dayMs);
  const text = pool[seed % pool.length];
  return {
    question: { id: 'daily', text, category: 'experience', intent: top ? `"${top.label}" 고치기 연습` : '하루 한 번 감 유지하기', traitsProbed: [], timeLimitSec: 60, fromPastQuestion: false, basis: null, askedBy: null },
    reason: top ? `요즘 자주 나오는 "${top.label}"을 고쳐 봐요` : '하루 한 번 감을 유지해요',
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
