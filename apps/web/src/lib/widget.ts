import { useEffect } from 'react';
import { hasInterest, jobInterest, localDay, profileCompleteness, todayTasks } from '@cc/core';
import { useJourney } from './journey.ts';
import { useInbox } from './store.ts';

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

/** 위젯 요약 계산 (오늘 화면과 같은 규칙) */
export function widgetSummary(j: ReturnType<typeof useJourney>, inbox: { kind: string; read?: boolean }[], now = new Date()): WidgetSummary {
  const tasks = todayTasks({ goals: j.goals, cards: j.cards, quests: j.quests, sessions: j.sessions, weakness: j.weakness, hasJobInterest: hasInterest(jobInterest(j.profile, j.goals)) });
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
  };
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
  const summary = widgetSummary(j, inbox);
  const key = JSON.stringify({ ...summary, updatedAt: '' });
  useEffect(() => {
    void pushWidget(summary);
  }, [key]);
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
