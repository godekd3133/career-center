import { useEffect } from 'react';
import { companyName, hasInterest, isGoalJob, isNewSince, jobInterest, localDay, profileCompleteness, todayTasks, type Goal, type JobPosting, type ScoredJob } from '@cc/core';
import { useRecommended } from './jobs.ts';
import { useJourney } from './journey.ts';
import { syncJobDigest } from './notify.ts';
import { useInbox, useSettings, type InboxItem } from './store.ts';
import { morningDoneByGoal } from './morningDone.ts';

/**
 * 휴대폰 홈 화면 위젯. 위젯은 웹 저장소를 읽을 수 없어서, 앱이 요약을 만들어 네이티브 공유 저장소에 써 준다.
 * - iOS: App Group UserDefaults + WidgetKit, Android: SharedPreferences + AppWidgetProvider
 * - 일반 브라우저와 데스크톱 앱에서는 아무 일도 하지 않는다
 */

export interface WidgetSummary {
  v: 1;
  updatedAt: string;
  /** 오늘 할 일 하나 */
  task: { title: string; href: string; date?: string } | null;
  /** 가장 가까운 면접. 남은 날은 위젯이 날짜로 다시 센다 (날이 바뀌어도 맞게) */
  interview: { company: string; date: string; href: string } | null;
  /** 알림함의 안 읽은 공고 수 */
  newJobs: number;
  /** 햄스터 모습(a~f)과 성장 단계(0~4) */
  look: string;
  stage: number;
  level: number;
  stageName: string;
  /** 오늘의 추천 공고. 새로 올라온 공고를 먼저, 그 안에서는 잘 맞는 순서로 */
  jobs: WidgetJob[];
  /** 티 안 나게 알리기. 위젯이 공고 자리에 중립 문구를 보인다 */
  discreet?: boolean;
}

export interface WidgetJob {
  id: string;
  company: string;
  role: string;
  /** 왜 맞는지 한 줄 */
  reason: string;
  /** 마감일(yyyy-mm-dd). 남은 날은 위젯이 센다 */
  deadline: string | null;
  isNew: boolean;
  /** 특히 잘 맞는 공고 */
  strong: boolean;
  /** 회사 동그라미 색 */
  color: string;
}

// 웹은 @capacitor/core를 쓰지 않아서, 앱이 넣어 주는 브리지(window.Capacitor)로 로컬 플러그인 CareerWidget을 직접 부른다
interface Bridge {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
  addListener?: (plugin: string, event: string, fn: (data: unknown) => void) => { remove: () => Promise<void> };
}
const bridge = (): Bridge | null => {
  const c = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  return c?.isNativePlatform?.() && c.nativePromise ? c : null;
};

/** 새 공고로 치는 기간: 사흘 안에 올라온 공고 */
const NEW_DAYS = 3;
// 아이패드의 아주 큰 위젯이 여섯 장까지 보여 준다
const WIDGET_JOBS = 6;

/**
 * 위젯에 보일 추천 공고.
 * 알림함에서 아직 안 본 공고와 최근 사흘 안에 올라온 공고를 먼저 두고, 그 안에서는 잘 맞는 순서로.
 * 새 공고가 모자라면 나머지 추천 공고로 채운다. 이미 목표로 만든 공고는 뺀다
 */
export function widgetJobs(recommended: ScoredJob[] | null, inbox: InboxItem[], goals: Goal[], now = new Date()): WidgetJob[] {
  const since = now.getTime() - NEW_DAYS * 86_400_000;
  const unread = new Set(inbox.filter((i) => i.kind === 'job' && !i.read && i.job).map((i) => i.job!.id));
  const pool = new Map<string, ScoredJob>();
  for (const j of recommended ?? []) pool.set(j.id, j);
  // 알림함에만 있는 새 공고도 함께 (추천 목록이 아직 안 왔거나 순위 밖으로 밀린 경우)
  for (const i of inbox) {
    if (i.kind !== 'job' || i.read || !i.job || pool.has(i.job.id)) continue;
    pool.set(i.job.id, { score: 0, reasons: [], ...i.job } as ScoredJob);
  }
  const ranked = [...pool.values()]
    .filter((j) => !isGoalJob(j, goals) && !(j.deadline && j.deadline.slice(0, 10) < localDay(now)))
    .map((j) => ({ j, isNew: unread.has(j.id) || isNewSince(j, since) }))
    .sort((a, b) => Number(b.isNew) - Number(a.isNew) || (b.j.score ?? 0) - (a.j.score ?? 0));
  return ranked.slice(0, WIDGET_JOBS).map(({ j, isNew }) => ({
    id: j.id,
    company: companyName(j.company),
    role: j.role,
    reason: j.reasons?.[0] ?? '',
    deadline: j.deadline ? j.deadline.slice(0, 10) : null,
    isNew,
    strong: !!j.strong,
    color: j.color,
  }));
}

/** 위젯 요약 계산 (오늘 화면과 같은 규칙) */
export function widgetSummary(j: ReturnType<typeof useJourney>, inbox: InboxItem[], now = new Date(), recommended: ScoredJob[] | null = null): WidgetSummary {
  const tasks = todayTasks({ goals: j.goals, cards: j.cards, quests: j.quests, sessions: j.sessions, weakness: j.weakness, hasJobInterest: hasInterest(jobInterest(j.profile, j.goals)), dailyMinutes: j.profile.prepMinutesPerDay, today: now, warmupDone: morningDoneByGoal(j.goals) });
  if (profileCompleteness(j.profile).percent === 0) tasks.unshift({ kind: 'profile', title: '나에 대해 알려주기', detail: '', href: '#/start' });
  const today = localDay(now);
  const next = j.goals
    .filter((g) => g.interviewDate && g.interviewDate >= today)
    .sort((a, b) => a.interviewDate.localeCompare(b.interviewDate))[0];
  return {
    v: 1,
    updatedAt: now.toISOString(),
    // D-day 할 일은 제목에 D-n을 굳히지 않고 날짜를 함께 넘긴다. 앱을 안 열어도 자정 뒤 위젯이 다시 센다
    task: tasks[0] ? (tasks[0].date && tasks[0].step ? { title: tasks[0].step, href: tasks[0].href, date: tasks[0].date } : { title: tasks[0].title, href: tasks[0].href }) : null,
    interview: next ? { company: next.company, date: next.interviewDate, href: `#/goal/${next.id}` } : null,
    newJobs: inbox.filter((i) => i.kind === 'job' && !i.read).length,
    look: j.avatar?.look ?? 'a',
    stage: j.level.stage,
    level: j.level.level,
    stageName: j.level.stageName,
    jobs: widgetJobs(recommended, inbox, j.goals, now),
  };
}

/**
 * 티 안 나게 알리기를 켜면 위젯에서도 회사 이름, 면접 D-day, 공고를 뺀다 (잠금 화면과 홈 화면에 뜨니까).
 * 햄스터와 레벨은 그대로, 오늘 할 일은 눌러서 여는 화면만 남긴다
 */
export function discreetSummary(s: WidgetSummary): WidgetSummary {
  return { ...s, discreet: true, task: s.task ? { title: '남겨 둘 메모가 있어요', href: s.task.href } : null, interview: null, newJobs: 0, jobs: [] };
}

// 위젯에서 공고 카드를 누르면 앱은 #/jobs/<id>로 열린다. 공고 화면은 위젯에 넘겼던 공고를 여기서 찾아 바로 연다
const WIDGET_JOBS_KEY = 'cc.widgetjobs.v1';
function rememberWidgetJobs(jobs: JobPosting[]) {
  try {
    localStorage.setItem(WIDGET_JOBS_KEY, JSON.stringify(jobs));
  } catch {
    /* noop */
  }
}
/** 위젯에서 누른 공고 */
export function widgetJob(id: string): JobPosting | null {
  try {
    const list = JSON.parse(localStorage.getItem(WIDGET_JOBS_KEY) || '[]') as JobPosting[];
    return list.find((j) => j.id === id) ?? null;
  } catch {
    return null;
  }
}

let last = '';
/** 요약을 네이티브로 넘긴다. 바뀐 게 없으면 다시 그리지 않는다 */
export async function pushWidget(summary: WidgetSummary) {
  const b = bridge();
  if (!b) return;
  const { updatedAt: _, ...rest } = summary;
  const key = JSON.stringify(rest);
  if (key === last) return;
  last = key;
  try {
    await b.nativePromise!('CareerWidget', 'update', { summary: JSON.stringify(summary) });
  } catch (e) {
    last = '';
    console.warn('위젯 갱신 실패', e);
  }
}

/** 앱 최상단에서 한 번 부른다. 데이터가 바뀔 때마다(cc-store) 위젯을 맞추고, 위젯을 눌러 열면 그 화면으로 간다 */
export function useHomeWidget() {
  const j = useJourney();
  const [inbox] = useInbox();
  const [settings] = useSettings();
  const rec = useRecommended(j.profile, j.goals);
  const summary = widgetSummary(j, inbox, new Date(), rec.jobs);
  const discreet = !!settings.notifyDiscreet;
  // 막힌 시간대가 바뀌어도 아침 추천 공고 알림을 다시 맞춘다
  const quietKey = JSON.stringify([settings.quietWork, settings.quietEvening, settings.quietWeekends]);
  const key = JSON.stringify({ ...summary, updatedAt: '', discreet, quietKey });
  const jobsOn = settings.jobAlerts !== false;
  useEffect(() => {
    if (!bridge()) return;
    // 내일 아침 추천 공고 알림도 지금 고른 공고로 맞춘다
    void syncJobDigest(summary.jobs, jobsOn);
    // 카드를 눌러 열 때 쓸 공고 원본을 남겨 둔다
    const ids = new Set(summary.jobs.map((w) => w.id));
    const full = [...(rec.jobs ?? []), ...inbox.flatMap((i) => (i.job ? [i.job] : []))].filter((x) => ids.has(x.id) && ids.delete(x.id));
    rememberWidgetJobs(full);
    void pushWidget(discreet ? discreetSummary(summary) : summary);
  }, [key, jobsOn]);
  useEffect(() => {
    const b = bridge();
    if (!b?.addListener) return;
    const handle = b.addListener('CareerWidget', 'widgetOpen', (data) => {
      const route = (data as { route?: string } | null)?.route;
      if (route) window.location.hash = route.startsWith('#') ? route : `#/${route.replace(/^\//, '')}`;
    });
    return () => void handle.remove();
  }, []);
}
