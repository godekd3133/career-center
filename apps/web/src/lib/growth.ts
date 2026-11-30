import { useEffect, useMemo, useState } from 'react';
import {
  activeGoals,
  addFitPoint,
  companyName,
  digestProfile,
  docFitScore,
  filled,
  finalizeRoadmap,
  growthNoticeKind,
  growthQuest,
  hiredGoal,
  isGoalJob,
  linkTermCard,
  missingCommon,
  myGrowthText,
  roleKeyword,
  roleTitle,
  topWeaknesses,
  weekKey,
  GROWTH_GOAL_ID,
  GROWTH_WATCH_MAX,
  type CommonTerm,
  type DocFit,
  type Experience,
  type FitPoint,
  type Goal,
  type JobPosting,
  type Profile,
  type Quest,
  type WorkLog,
} from '@cc/core';
import { api } from './api.ts';
import { jobDetail, useRecommended } from './jobs.ts';
import { readCompanyPicks, readGoals, readGrowthStored, readInbox, readProfile, readSettings, readWeakness, uid, updateGoals, updateQuests, useGrowthStored, writeGrowthStored, writeInbox } from './store.ts';

/**
 * 나의 성장 (#/me/growth). 저장 키 cc.growth.v1 하나에 모은다 (이 기기에만, 동기화와 백업 묶음에는 아직 넣지 않음).
 * 이번 주 하나 과제는 기존 과제 목록(cc.quests)에 목표 id 'growth'로 담는다. 목표 목록에 없는 id라 목표 화면과 오늘 할 일에는 나오지 않고,
 * 결과물을 내면 기존 성장 규칙대로 실행력에 들어간다.
 */

export interface GrowthState {
  /** 키울 공고. 목표와 같은 모양이지만 목표 목록에는 넣지 않는다 */
  watch: Goal[];
  /** 목표나 키울 공고 id → 서류가 공고 요건을 채운 점수 기록 */
  fit: Record<string, FitPoint[]>;
  /** 이번 주 하나: 담은 주, 과제 id, 채울 말, 담을 때의 점수 */
  week?: { week: string; questId: string; term: string; before: Record<string, number> };
  /** 일하는 중이면 한 주에 한 번 이번 주에 한 일을 남긴다. 사용자가 켰을 때만 (합격만으로는 켜지 않는다) */
  working?: boolean;
  /** 설정의 "일주일에 한 번 알려 주기". 없으면 꺼짐 (예전에 저장한 사람도 꺼짐으로 읽는다) */
  weekly?: boolean;
  /** 최종 합격 뒤 "일한 기록 남기기"를 소개한 목표 id. 한 목표에 한 번만 */
  hireIntro?: string;
  logs: WorkLog[];
  /** 합격한 뒤 키울 공고를 다음 단계 공고로 바꾸자고 한 번 권했는지 */
  careerAsked?: boolean;
  /** 알림함에 성장 알림을 넣은 마지막 주 */
  notedWeek?: string;
}

const EMPTY = (): GrowthState => ({ watch: [], fit: {}, logs: [] });
const normalize = (s: Partial<GrowthState> | null): GrowthState => ({ ...EMPTY(), ...(s ?? {}), watch: s?.watch ?? [], fit: s?.fit ?? {}, logs: s?.logs ?? [] });

export function readGrowth(): GrowthState {
  return normalize(readGrowthStored<Partial<GrowthState> | null>(null));
}
export function updateGrowth(fn: (s: GrowthState) => GrowthState) {
  const prev = readGrowth();
  const next = fn(prev);
  if (next !== prev) writeGrowthStored(next);
}
export function useGrowth(): GrowthState {
  const [raw] = useGrowthStored<Partial<GrowthState> | null>(() => null);
  return useMemo(() => normalize(raw), [raw]);
}

// ───────── 키울 공고 ─────────

/** 공고를 키울 공고로 담는다. 목표에 이미 있거나 세 개가 찼으면 담지 않는다 */
export function addWatch(job: JobPosting): 'added' | 'full' | 'dup' | 'goal' {
  const s = readGrowth();
  if (isGoalJob(job, readGoals())) return 'goal';
  if (isGoalJob(job, s.watch)) return 'dup';
  if (s.watch.length >= GROWTH_WATCH_MAX) return 'full';
  const goal: Goal = {
    id: `w-${uid()}`,
    company: companyName(job.company),
    role: roleTitle(job.role),
    postingText: job.postingText,
    extraNotes: '',
    interviewDate: '',
    createdAt: new Date().toISOString(),
    posting: {
      source: job.source,
      url: job.url,
      deadline: job.deadline,
      location: filled(job.location) || undefined,
      role: job.role,
      career: filled(job.career) || undefined,
      skills: job.skills.length ? job.skills.slice(0, 12) : undefined,
    },
  };
  updateGrowth((g) => ({ ...g, watch: [...g.watch, goal] }));
  // 목록에서 받은 본문이 짧으면 공고 원문을 읽어 채운다 (목표 만들기와 같은 길)
  if (!job.hasDetail)
    void jobDetail(job.id).then((d) => {
      if (!d?.postingText || d.postingText.length <= job.postingText.length) return;
      updateGrowth((g) => ({ ...g, watch: g.watch.map((w) => (w.id === goal.id && w.postingText === job.postingText ? { ...w, postingText: d.postingText } : w)) }));
    });
  return 'added';
}

export function removeWatch(id: string) {
  updateGrowth((g) => {
    const fit = { ...g.fit };
    delete fit[id];
    return { ...g, watch: g.watch.filter((w) => w.id !== id), fit };
  });
}

const cardSummary = (c: Experience) => [c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 300);

/**
 * 키울 공고를 내 경험과 견준다. 목표의 회사 알아보기와 나와 비교하기를 같은 서버 경로로 돌린다 (주간 한도에 들어간다).
 * 비교에서 나온 과제 제안은 쓰지 않는다. 키울 공고는 이번 주 하나로만 채운다.
 */
export async function compareWatch(id: string, signal: AbortSignal): Promise<void> {
  const provider = readSettings().provider;
  let goal = readGrowth().watch.find((w) => w.id === id);
  if (!goal) return;
  if (!goal.research) {
    const target = { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes: '', interviewType: 'mixed' as const, questionCount: 6 };
    const research = await api.research(provider, target, digestProfile(readProfile()), signal, { pick: readCompanyPicks()[goal.company], location: goal.posting?.location });
    updateGrowth((g) => ({ ...g, watch: g.watch.map((w) => (w.id === id ? { ...w, research } : w)) }));
    goal = { ...goal, research };
  }
  const cards = readProfile().experiences;
  const plan = await api.roadmap(
    {
      provider,
      goal: { company: goal.company, role: goal.role, postingText: goal.postingText },
      insight: goal.research!,
      cards: cards.map((c) => ({ title: c.title, summary: cardSummary(c) })),
      weaknesses: topWeaknesses(readWeakness(), 3).map((w) => w.label),
    },
    signal,
  );
  const fresh = readGrowth().watch.find((w) => w.id === id);
  if (!fresh) return;
  const { roadmap } = finalizeRoadmap(plan, fresh, cards, uid);
  updateGrowth((g) => ({ ...g, watch: g.watch.map((w) => (w.id === id ? { ...w, roadmap } : w)) }));
}

// ───────── 적합도 기록 ─────────

export interface FitTarget {
  id: string;
  kind: 'watch' | 'goal';
  company: string;
  role: string;
  fit: DocFit | null;
  log: FitPoint[];
  goal: Goal;
}

/** 점수를 볼 곳: 키울 공고 먼저, 그다음 진행 중인 목표 */
export function fitTargets(goals: Goal[], s: GrowthState, cards: Experience[]): FitTarget[] {
  const one = (g: Goal, kind: FitTarget['kind']): FitTarget => ({ id: g.id, kind, company: g.company, role: g.role, fit: docFitScore(g, cards), log: s.fit[g.id] ?? [], goal: g });
  return [...s.watch.map((g) => one(g, 'watch')), ...activeGoals(goals).map((g) => one(g, 'goal'))];
}

/** 지금 점수를 기록에 남긴다. 경험 카드나 과제, 비교 결과가 바뀌었을 때만, 하루 한 번까지 */
export function recordFits(goals: Goal[], cards: Experience[]) {
  updateGrowth((s) => {
    let changed = false;
    const fit = { ...s.fit };
    for (const t of fitTargets(goals, s, cards)) {
      if (!t.fit) continue;
      const prev = fit[t.id] ?? [];
      const next = addFitPoint(prev, t.fit);
      if (next !== prev) {
        fit[t.id] = next;
        changed = true;
      }
    }
    return changed ? { ...s, fit } : s;
  });
}

// ───────── 자주 나오는 요건 중 내가 빈 것 ─────────

/** 관심 직무 이름 (문구에 쓴다). 희망 직무가 없으면 진행 중인 목표의 직무 */
export function interestRole(profile: Profile, goals: Goal[]): string {
  const r = profile.desiredRoles[0] ?? activeGoals(goals)[0]?.role ?? '';
  return r ? roleKeyword(r) : '';
}

/** 자주 나오는 말을 셀 맞춤 공고 수. 맞춤 공고 목록에는 본문이 없어서 상세를 읽어 온다 */
const COMMON_READ = 20;

/** 맞춤 공고 상세를 몇 개씩 차례로 읽어 온다. 읽은 것부터 돌려준다 (상세는 jobs.ts가 한 번 받으면 다시 묻지 않는다) */
function useDetails(ids: string[]): { read: Map<string, JobPosting>; pending: boolean } {
  const key = ids.join(',');
  const [state, setState] = useState<{ key: string; read: Map<string, JobPosting>; pending: boolean }>({ key: '', read: new Map(), pending: false });
  useEffect(() => {
    if (!ids.length) return setState({ key, read: new Map(), pending: false });
    let alive = true;
    const read = new Map<string, JobPosting>();
    setState({ key, read, pending: true });
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id && alive; id = queue.shift()) {
        const d = await jobDetail(id, 15_000);
        if (!alive) return;
        if (d?.postingText) {
          read.set(id, d);
          setState({ key, read: new Map(read), pending: true });
        }
      }
    };
    void Promise.all([worker(), worker(), worker()]).then(() => alive && setState({ key, read: new Map(read), pending: false }));
    return () => {
      alive = false;
    };
  }, [key]);
  return state.key === key ? state : { read: new Map(), pending: ids.length > 0 };
}

/** 내 관심 직무의 맞춤 공고와 내 목표, 키울 공고에서 자주 나오는 말 중 내가 빈 것 위에서 세 개 */
export function useCommonGaps(profile: Profile, goals: Goal[], s: GrowthState): { loading: boolean; gaps: CommonTerm[]; total: number; role: string } {
  const rec = useRecommended(profile, goals);
  const role = interestRole(profile, goals);
  const mine = myGrowthText(profile);
  const ids = useMemo(() => (rec.jobs ?? []).slice(0, COMMON_READ).map((j) => j.id), [rec.jobs]);
  const details = useDetails(ids);
  return useMemo(() => {
    const listed = (rec.jobs ?? []).slice(0, COMMON_READ).map((j) => details.read.get(j.id) ?? j).filter((j) => j.postingText.trim() || j.skills.length);
    const postings = [...listed, ...activeGoals(goals).map((g) => ({ id: g.id, postingText: g.postingText, skills: g.posting?.skills ?? [] })), ...s.watch.map((g) => ({ id: g.id, postingText: g.postingText, skills: g.posting?.skills ?? [] }))];
    const words = [...profile.desiredRoles, role].filter(Boolean);
    return { loading: rec.loading || details.pending, gaps: missingCommon(postings, mine, words), total: postings.length, role };
  }, [rec.jobs, rec.loading, details, goals, s.watch, mine, role]);
}

// ───────── 이번 주 하나 ─────────

/** 이번 주 하나로 담은 과제 (이번 주 것만). 끝냈으면 끝낸 채로 돌려준다 */
export function weekQuestOf(s: GrowthState, quests: Quest[], now = new Date()): Quest | null {
  if (!s.week || s.week.week !== weekKey(now)) return null;
  return quests.find((q) => q.id === s.week!.questId) ?? null;
}

/** 빈칸 하나를 이번 주 과제로 담는다. 담을 때의 점수를 남겨 끝낸 뒤 견준다 */
export function takeWeekQuest(term: CommonTerm, role: string, before: Record<string, number>): Quest {
  const q = growthQuest(term, role, uid());
  updateQuests((list) => [...list.filter((x) => !(x.goalId === GROWTH_GOAL_ID && x.status === 'accepted')), q]);
  updateGrowth((s) => ({ ...s, week: { week: weekKey(), questId: q.id, term: term.term, before } }));
  return q;
}

/** 이번 주 하나를 끝냈다. 결과물로 만든 경험 카드를 그 말이 든 요건에 잇는다 (목표와 키울 공고 모두) */
export function finishWeekQuest(q: Quest, patch: Partial<Quest>) {
  updateQuests((list) => list.map((x) => (x.id === q.id ? { ...x, ...patch } : x)));
  const card = patch.cardId ? readProfile().experiences.find((c) => c.id === patch.cardId) : undefined;
  if (!card) return;
  updateGoals((list) => list.map((g) => (g.roadmap && !g.archivedAt ? { ...g, roadmap: linkTermCard(g.roadmap, q.target, card) } : g)));
  updateGrowth((s) => ({ ...s, watch: s.watch.map((w) => (w.roadmap ? { ...w, roadmap: linkTermCard(w.roadmap, q.target, card) } : w)) }));
  recordFits(readGoals(), readProfile().experiences);
}

/** 이번 주 하나를 그만둔다 */
export function dropWeekQuest(q: Quest) {
  updateQuests((list) => list.map((x) => (x.id === q.id ? { ...x, status: 'dropped' } : x)));
  updateGrowth((s) => ({ ...s, week: undefined }));
}

/** 목표 결과를 쓸 때 쓰는 가짜 목표 (결과물 내기 화면이 회사와 직무를 읽는다) */
export function growthGoal(role: string): Goal {
  return { id: GROWTH_GOAL_ID, company: '', role, postingText: '', extraNotes: '', interviewDate: '', createdAt: '' };
}

// ───────── 일하는 중 ─────────

/** 일하는 중인지: 사용자가 켰을 때만. 합격했다고 적은 것만으로는 켜지 않고, 그 순간 한 번 소개만 한다 */
export function isWorking(s: GrowthState): boolean {
  return !!s.working;
}

export function setWorking(on: boolean) {
  updateGrowth((s) => ({ ...s, working: on }));
}

/** 최종 합격을 적었고 아직 "일한 기록 남기기"를 소개하지 않은 목표 */
export function hireIntroGoal(s: GrowthState, goals: Goal[]): Pick<Goal, 'id' | 'company' | 'role'> | null {
  const hired = hiredGoal(goals);
  if (!hired || s.working || s.hireIntro === hired.id) return null;
  return hired;
}

/** 소개를 봤다 (켰든 넘겼든). on이면 일하는 중도 켠다 */
export function answerHireIntro(goalId: string, on: boolean) {
  updateGrowth((s) => ({ ...s, hireIntro: goalId, working: on ? true : s.working }));
}

export function setWeeklyNotice(on: boolean) {
  updateGrowth((s) => ({ ...s, weekly: on }));
}

export function saveWorkLog(text: string, cardIds: string[]) {
  const now = new Date();
  updateGrowth((s) => ({ ...s, logs: [{ id: uid(), week: weekKey(now), at: now.toISOString(), text, cardIds }, ...s.logs.filter((l) => l.week !== weekKey(now))].slice(0, 60) }));
}

export function markCareerAsked() {
  updateGrowth((s) => ({ ...s, careerAsked: true }));
}

// ───────── 주 1회 알림 (켠 사람만) ─────────

/**
 * 설정에서 "일주일에 한 번 알려 주기"를 켠 사람만 한 주에 한 번 알림함에 남긴다 (기본은 꺼짐).
 * 일하는 중이면 이번 주에 한 일 남기기, 키울 공고가 있으면 이번 주 하나 고르기.
 * 꺼 두면 예전에 넣어 둔 읽지 않은 성장 알림도 거둔다.
 */
export function growthInbox(now = new Date()) {
  const s = readGrowth();
  const week = weekKey(now);
  if (!s.weekly) {
    const list = readInbox();
    const kept = list.filter((i) => !(i.id.startsWith('growth-') && !i.read));
    if (kept.length !== list.length) writeInbox(kept);
    return;
  }
  const kind = growthNoticeKind({ on: true, watching: s.watch.length > 0, working: isWorking(s), logs: s.logs, notedWeek: s.notedWeek }, now);
  if (!kind) return;
  const id = `growth-${week}`;
  const list = readInbox();
  if (!list.some((i) => i.id === id))
    writeInbox([
      kind === 'log'
        ? { id, kind: 'reminder', at: now.toISOString(), title: '이번 주에 한 일 1분 남기기', body: '말이나 글로 남기면 경험 카드 초안으로 바꿔 드려요.', url: '#/me/growth' }
        : { id, kind: 'reminder', at: now.toISOString(), title: '이번 주에 채울 것 하나 골라요', body: `${s.watch[0].company} 공고에 다가가는 과제 하나예요.`, url: '#/me/growth' },
      ...list,
    ]);
  updateGrowth((g) => ({ ...g, notedWeek: week }));
}
