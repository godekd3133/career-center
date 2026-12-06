import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { useRoute } from './lib/router.ts';
import { TAB_SWITCH_EVENT } from './lib/motion.ts';
import { useGoals, useInbox, useProfile, useSavedJobs, useSessions, useSettings } from './lib/store.ts';
import { checkInbox } from './lib/jobs.ts';
import { growthInbox } from './lib/growth.ts';
import { jobInterest } from '@cc/core';
import { go } from './lib/router.ts';
import { rememberRoute } from './lib/startFlow.ts';
import { syncJobInterest, syncReminders } from './lib/notify.ts';
import { TodayPage } from './pages/Today.tsx';
import { Bell, Flag, Menu, Mic, Sun, UserRound } from 'lucide-react';
import { useState } from 'react';
import { SideMenu } from './components/SideMenu.tsx';
import { Missing } from './components/Missing.tsx';
import { autoPickProvider } from './lib/ai.ts';
import { prefetchOnOpen } from './lib/mockPrefetch.ts';
import { LevelUp, Toaster } from './components/Overlays.tsx';
import { EnergyChip, TiredSheet } from './components/Energy.tsx';
import { useHomeWidget } from './lib/widget.ts';
import { StageCheckHost } from './components/StageCheck.tsx';
import { SyncNudgeHost } from './components/SyncNudge.tsx';
import { InstallNudge } from './components/InstallNudge.tsx';
import { SyncBadge } from './components/SyncBadge.tsx';
import { RouteBoundary } from './components/RouteBoundary.tsx';
import { clearChunkReload, isChunkLoadError, reloadOnceForChunk } from './lib/chunkReload.ts';

// 첫 화면(오늘, 시작)만 먼저 받고, 나머지 화면은 열 때 받는다.
// 첫 화면을 그린 뒤 한가할 때 미리 받아 두어서, 옮겨 갈 때는 기다리지 않는다.
const prefetchers: (() => Promise<unknown>)[] = [];
function page<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  prefetchers.push(load);
  return lazy(() =>
    load().then(
      (m) => {
        clearChunkReload();
        return { default: m[name] as ComponentType<any> };
      },
      (e) => {
        // 새 버전이 올라가 예전 화면 코드 파일이 없어졌을 때: 한 번만 새로 불러온다
        if (isChunkLoadError(e) && reloadOnceForChunk()) return new Promise<never>(() => undefined);
        throw e;
      },
    ),
  );
}
function prefetchPages() {
  const run = () => prefetchers.forEach((load) => void load().catch(() => undefined));
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 3000 });
  else setTimeout(run, 1200);
}
// 시작 흐름은 처음 한 번만 쓰니 열 때 받는다 (처음 쓰는 사람은 받는 동안 잠깐 빈 화면)
const StartPage = page(() => import('./pages/Start.tsx'), 'StartPage');
const WarmupPage = page(() => import('./pages/Start.tsx'), 'WarmupPage');
const ResumeBuilderPage = page(() => import('./pages/ResumeBuilder.tsx'), 'ResumeBuilderPage');
const JobsPage = page(() => import('./pages/Jobs.tsx'), 'JobsPage');
const InboxPage = page(() => import('./pages/Jobs.tsx'), 'InboxPage');
const GoalsPage = page(() => import('./pages/Goals.tsx'), 'GoalsPage');
const GoalNewPage = page(() => import('./pages/Goals.tsx'), 'GoalNewPage');
const StorySplitPage = page(() => import('./pages/StorySplit.tsx'), 'StorySplitPage');
const GoalPage = page(() => import('./pages/Goal.tsx'), 'GoalPage');
const ProbeMapPage = page(() => import('./components/ProbeMap.tsx'), 'ProbeMapPage');
const SettingsPage = page(() => import('./pages/Settings.tsx'), 'SettingsPage');
const PlanPage = page(() => import('./pages/Plan.tsx'), 'PlanPage');
const OnboardingPage = page(() => import('./pages/Onboarding.tsx'), 'OnboardingPage');
const DiscoverPage = page(() => import('./pages/Discover.tsx'), 'DiscoverPage');
const MePage = page(() => import('./pages/Me.tsx'), 'MePage');
const GrowthPage = page(() => import('./pages/Growth.tsx'), 'GrowthPage');
const CardsPage = page(() => import('./pages/Me.tsx'), 'CardsPage');
const MasterPortfolioPage = page(() => import('./pages/Portfolio.tsx'), 'MasterPortfolioPage');
const ResumeDesignPage = page(() => import('./pages/ResumeDesign.tsx'), 'ResumeDesignPage');
const WeaknessPage = page(() => import('./pages/Me.tsx'), 'WeaknessPage');
const HabitsPage = page(() => import('./pages/Habits.tsx'), 'HabitsPage');
const AvatarPage = page(() => import('./pages/Me.tsx'), 'AvatarPage');
const PracticeHub = page(() => import('./pages/Practice.tsx'), 'PracticeHub');
const PacePage = page(() => import('./pages/Practice.tsx'), 'PacePage');
const NumberDrillPage = page(() => import('./pages/NumberDrill.tsx'), 'NumberDrillPage');
const SalaryTalkPage = page(() => import('./pages/SalaryTalk.tsx'), 'SalaryTalkPage');
const CodeAskPage = page(() => import('./pages/CodeAsk.tsx'), 'CodeAskPage');
const ScreenAskPage = page(() => import('./pages/ScreenAsk.tsx'), 'ScreenAskPage');
const ForeignAskPage = page(() => import('./pages/ForeignAsk.tsx'), 'ForeignAskPage');
const StoryDigPage = page(() => import('./pages/StoryDig.tsx'), 'StoryDigPage');
const GroupInterviewPage = page(() => import('./pages/GroupInterview.tsx'), 'GroupInterviewPage');
const ResultsPage = page(() => import('./pages/Results.tsx'), 'ResultsPage');
const InterviewPage = page(() => import('./pages/Interview.tsx'), 'InterviewPage');
const MockGatePage = page(() => import('./pages/MockGate.tsx'), 'MockGatePage');
const DebatePage = page(() => import('./pages/Debate.tsx'), 'DebatePage');
const MorningTenPage = page(() => import('./pages/goal/MorningTen.tsx'), 'MorningTenPage');
const RoleplayPage = page(() => import('./pages/Roleplay.tsx'), 'RoleplayPage');
const ReportPage = page(() => import('./pages/Report.tsx'), 'ReportPage');
const AptitudePage = page(() => import('./pages/Aptitude.tsx'), 'AptitudePage');
const PersonalityPage = page(() => import('./pages/Personality.tsx'), 'PersonalityPage');
const LegalPage = page(() => import('./pages/Legal.tsx'), 'LegalPage');
const RetroPage = page(() => import('./pages/retro/RetroPage.tsx'), 'RetroPage');
const LetterImportPage = page(() => import('./pages/letterImport/LetterImport.tsx'), 'LetterImportPage');

/** 최상위 탭은 4개로 고정한다 (docs/UX.md) */
const TABS = [
  { key: 'today', label: '오늘', icon: Sun },
  { key: 'goals', label: '목표', icon: Flag },
  { key: 'practice', label: '면접', icon: Mic },
  { key: 'me', label: '나', icon: UserRound },
] as const;

/** 위쪽에 보이는 화면 이름 */
const TITLES: Record<string, string> = {
  today: '오늘',
  goals: '목표',
  goal: '목표',
  'goal/new': '새 목표',
  'goals/split': '회사마다 앞세울 경험',
  report: '모의면접 결과',
  retro: '이번 지원 돌아보기',
  practice: '면접 연습',
  'practice/personality': '인성검사',
  'practice/aptitude': '적성검사',
  'practice/pace': '말하기 훈련',
  'practice/numbers': '성과 숫자 털기',
  'practice/salary': '연봉 이야기 연습',
  'practice/code': '내 코드로 기술면접',
  'practice/screens': '내 화면으로 포트폴리오 면접',
  'practice/foreign': '외국인 지원자 질문 연습',
  'practice/story': '내 경험을 1분 말로',
  'practice/group': '조별 인성면접',
  'practice/speaking': '말하기 습관 훈련',
  'practice/situations': '직무와 상황별 연습',
  'practice/tests': '인적성 검사 준비',
  me: '나',
  'me/cards': '경험 카드',
  'me/portfolio': '마스터 포트폴리오',
  'me/discover': '대화로 경험 찾기',
  'me/import': '예전 자소서로 카드 만들기',
  'me/weakness': '약점 지도',
  'me/results': '지원 기록',
  'me/avatar': '햄스터 꾸미기',
  'me/profile': '내 정보와 서류',
  'me/resume': '이력서 디자인',
  'me/settings': '설정',
  'me/settings/interview': '면접 진행',
  'me/settings/notify': '알림',
  'me/settings/growth': '나의 성장',
  'me/settings/sync': '기기 간 동기화',
  'me/settings/peer': '다른 지원자와 나누기',
  'me/settings/data': '내 데이터',
  'me/plan': 'AI와 구독',
  'legal/privacy': '개인정보처리방침',
  'legal/terms': '이용약관',
  jobs: '채용공고',
  inbox: '알림함',
};

/** 경로가 어느 탭에 속하는지 */
function tabOf(page: string): string {
  if (page === 'goals' || page === 'goal' || page === 'report' || page === 'jobs' || page === 'retro') return 'goals';
  // 모의면접, 토론, 역할극 방은 연습 탭 화면이다 (방 안에서는 탭 줄을 숨긴다)
  if (page === 'practice' || page === 'interview' || page === 'mock' || page === 'debate' || page === 'roleplay') return 'practice';
  if (page === 'me' || page === 'legal') return 'me';
  if (page === 'inbox') return '';
  return 'today';
}

export function App() {
  const [page, ...params] = useRoute();
  useEffect(prefetchPages, []);
  const [goals] = useGoals();
  const [settings] = useSettings();
  useHomeWidget();
  // 면접 일정이나 연습 시간이 바뀌면 앱 밖 알림 예약을 다시 맞춘다
  // AI를 아직 고르지 않았는데 연결된 구독이 있으면 대신 고른다
  useEffect(() => {
    // 고른 뒤, 앞으로 면접 날짜가 있는 목표의 다음 모의면접 질문을 뒤에서 미리 만든다 (첫 화면을 그린 뒤 조금 있다가)
    void autoPickProvider().then(() => window.setTimeout(() => void prefetchOnOpen(), 5000));
  }, []);
  // 저장한 공고의 마감 알림도 함께 맞추니, 저장한 공고나 그 알림 설정이 바뀌어도 다시 맞춘다
  const [savedJobs] = useSavedJobs();
  const savedKey = savedJobs.map((x) => `${x.id}@${x.deadline}`).join(',');
  const [profile] = useProfile();
  const [sessions] = useSessions();
  // 서류를 보고 챙기는 알림(자소서 뒤 연습, 마감 전날 빠진 서류)도 있으니, 이 회사 연습이나 회사용 이력서가 생겨도 다시 맞춘다
  const docKey = [...sessions.filter((x) => x.goalId && x.answers.length).map((x) => x.id), ...(profile.resumeVersions ?? []).map((v) => v.id)].join(',');
  useEffect(() => {
    const sync = () => void syncReminders(goals, settings.dailyTime);
    sync();
    // 예약이 실패했으면 앱으로 돌아올 때 다시 맞춘다 (같은 목록이면 아무것도 하지 않는다)
    const onVis = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [goals, settings.dailyTime, savedKey, docKey, settings.savedDeadlineAlerts, settings.notifyDiscreet, JSON.stringify([settings.quietWork, settings.quietEvening, settings.quietWeekends])]);
  const inRoom = page === 'interview' || page === 'mock' || page === 'debate' || page === 'roleplay' || page === 'start' || page === 'morning';
  // 시작 흐름을 끝내기 전에는 언제 열어도 시작 흐름으로 (도중에 닫았으면 이어서 한다).
  // 예전부터 쓰던 사람(목표, 면접 기록, 경험 카드, 이력서가 있으면)은 그대로 둔다
  const fresh = !settings.onboarded && goals.length === 0 && sessions.length === 0 && profile.experiences.length === 0 && !profile.resumeText;
  useEffect(() => {
    if (!fresh || page === 'start' || page === 'legal') return;
    // 링크로 처음 들어왔으면 그 주소를 기억했다가 시작 흐름을 마치면 보낸다
    rememberRoute([page, ...params].join('/'));
    go('start');
  }, [fresh, page]);
  const [inbox] = useInbox();
  const unread = inbox.filter((i) => !i.read).length;
  // 새 공고와 지난 알림을 알림함에 모은다: 열 때, 다시 볼 때, 켜 둔 동안 30분마다
  useEffect(() => {
    const jobsOn = settings.jobAlerts !== false;
    const run = () => {
      void checkInbox(profile, goals, settings.dailyTime, jobsOn);
      growthInbox();
    };
    void syncJobInterest(jobsOn ? jobInterest(profile, goals) : { roles: [], skills: [], careerStage: '', location: '' });
    run();
    const t = window.setInterval(run, 30 * 60_000);
    const onVis = () => document.visibilityState === 'visible' && run();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [JSON.stringify([profile.desiredRoles, profile.skills, profile.careerStage, goals.map((g) => g.role)]), settings.dailyTime, settings.jobAlerts]);

  let body;
  switch (page) {
    case 'goals':
      body = params[0] === 'split' ? <StorySplitPage /> : <GoalsPage />;
      break;
    case 'goal':
      // 면접관이 찌를 곳 지도는 목표 안의 따로 된 화면이다 (#/goal/<id>/probe/<자소서 key>)
      body = params[0] === 'new' ? <GoalNewPage /> : params[1] === 'probe' ? <ProbeMapPage key={params.join('/')} goalId={params[0]} letterKey={params[2]} /> : <GoalPage key={params.join('/')} goalId={params[0]} stage={params[1]} tab={params[2]} />;
      break;
    case 'interview':
      body = <InterviewPage sessionId={params[0]} />;
      break;
    case 'mock':
      // 앱 곳곳의 "면접장 들어가기": 추천대로 질문을 받아 바로 면접장 앞으로
      body = <MockGatePage key={params[0]} goalId={params[0]} />;
      break;
    case 'debate':
      body = <DebatePage goalId={params[0]} />;
      break;
    case 'roleplay':
      body = <RoleplayPage key={params[0] ?? 'basic'} goalId={params[0]} />;
      break;
    case 'start':
      body = params[0] === 'warmup' ? <WarmupPage /> : params[0] === 'resume' ? <ResumeBuilderPage /> : <StartPage />;
      break;
    case 'jobs':
      body = <JobsPage pick={params[0]} />;
      break;
    case 'inbox':
      body = <InboxPage />;
      break;
    case 'report':
      body = <ReportPage key={params.join('/')} sessionId={params[0]} retry={params[1] === 'retry'} retryQuestionId={params[1] === 'retry' && params[2] ? decodeURIComponent(params[2]) : undefined} />;
      break;
    case 'morning':
      // 면접 당일 아침 10분 (#/morning/<목표 id>)
      body = <MorningTenPage key={params[0]} goalId={params[0]} />;
      break;
    case 'retro':
      body = <RetroPage goalId={params[0]} />;
      break;
    case 'practice':
      body = params[0] === 'personality' ? <PersonalityPage /> : params[0] === 'aptitude' ? <AptitudePage /> : params[0] === 'pace' ? <PacePage /> : params[0] === 'code' ? <CodeAskPage /> : params[0] === 'screens' ? <ScreenAskPage /> : params[0] === 'foreign' ? <ForeignAskPage /> : params[0] === 'story' ? <StoryDigPage /> : params[0] === 'group' ? <GroupInterviewPage /> : params[0] === 'salary' ? <SalaryTalkPage key={params.join('/')} goalId={params[1] === 'goal' ? params[2] : undefined} /> : params[0] === 'numbers' ? <NumberDrillPage key={params.join('/')} cardId={params[1] === 'card' ? params[2] : undefined} goalId={params[1] === 'goal' ? params[2] : undefined} /> : <PracticeHub key={params[0] ?? ''} section={params[0]} />;
      break;
    case 'me':
      body =
        params[0] === 'cards' ? <CardsPage /> :
        params[0] === 'portfolio' ? <MasterPortfolioPage /> :
        params[0] === 'growth' ? <GrowthPage /> :
        params[0] === 'resume' ? <ResumeDesignPage key={params.slice(1).join('/')} goalId={params[1]} versionId={params[2]} /> :
        params[0] === 'import' ? <LetterImportPage goalId={params[1]} /> :
        params[0] === 'discover' ? <DiscoverPage key={params.join('/')} forDocGoalId={params[1] === 'doc' ? params[2] : undefined} fromForm={params[3] === 'form'} formItemId={params[4]} fromSessionId={params[1] === 'from' ? params[2] : undefined} /> :
        params[0] === 'weakness' ? <WeaknessPage key={params[1] ?? ''} openKey={params[1] ? decodeURIComponent(params[1]) : undefined} /> :
        params[0] === 'habits' ? <HabitsPage /> :
        params[0] === 'results' ? <ResultsPage /> :
        params[0] === 'avatar' ? <AvatarPage /> :
        params[0] === 'profile' ? <OnboardingPage key={params[1] ?? ''} tab={params[1]} /> :
        params[0] === 'settings' ? <SettingsPage key={params[1] ?? ''} section={params[1]} /> :
        params[0] === 'plan' ? <PlanPage /> :
        <MePage />;
      break;
    case 'legal':
      body = <LegalPage doc={params[0]} />;
      break;
    case 'home':
    case 'today':
      body = <TodayPage />;
      break;
    default:
      body = <Missing title="없는 화면이에요" detail="주소가 바뀌었거나 잘못 들어왔어요." />;
  }

  // 다른 탭의 방으로 들어가기 직전에 탭 줄이 먼저 그 탭으로 옮겨 간다 (lib/motion.ts switchTabThen)
  const [tabAhead, setTabAhead] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setTabAhead((e as CustomEvent<string | null>).detail);
    window.addEventListener(TAB_SWITCH_EVENT, on);
    return () => window.removeEventListener(TAB_SWITCH_EVENT, on);
  }, []);
  useEffect(() => setTabAhead(null), [page, params[0]]);
  const active = tabAhead ?? tabOf(page);
  const activeIdx = TABS.findIndex((t) => t.key === active);
  const [menu, setMenu] = useState(false);
  // 본문에 큰 제목이 있으면 위쪽 바 제목은 그 제목을 지나 내려갔을 때만 보인다 (같은 제목이 두 번 보이지 않게)
  const [barTitle, setBarTitle] = useState(true);
  useEffect(() => {
    const update = () => {
      const h1 = document.querySelector('.route h1');
      setBarTitle(!h1 || h1.getBoundingClientRect().bottom < 64);
    };
    const t = window.setTimeout(update, 0);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('scroll', update);
    };
  }, [page, params[0]]);
  const path = [page, ...params].join('/');
  const title = TITLES[path] ?? (path.startsWith('me/discover/doc') ? '대화로 서류 채우기' : TITLES[[page, params[0]].join('/')]) ?? TITLES[page] ?? '';
  return (
    <div className={`shell ${inRoom ? 'shell--room' : ''}`}>
      {!inRoom && <SideMenu open={menu} onClose={() => setMenu(false)} active={active} path={path} />}
      {!inRoom && (
        <header className="topbar">
          <button className="menu-btn" onClick={() => setMenu(true)} aria-label="메뉴 열기" aria-expanded={menu} aria-controls="side-menu">
            <Menu size={24} />
          </button>
          <span className={`top-title ${barTitle ? '' : 'hidden'}`}>{title}</span>
          <EnergyChip />
          <a className={`bell ${page === 'inbox' ? 'on' : ''}`} href="#/inbox" aria-label={unread ? `알림함, 안 읽은 알림 ${unread}개` : '알림함'}>
            <Bell size={22} />
            {unread > 0 && <span className="bell-dot">{unread > 9 ? '9+' : unread}</span>}
          </a>
        </header>
      )}
      {/* 날짜가 지났는데 소식이 없는 목표에 서류 냈는지, 결과, 면접 날짜를 묻는다 */}
      {!inRoom && !fresh && page !== 'legal' && <StageCheckHost />}
      {!inRoom && <SyncBadge hidden={page === 'me' && params[0] === 'settings' && params[1] === 'sync'} />}
      {/* 경험 카드가 쌓이면 보관함(기기 간 동기화)을 켜 두자고 두 번까지만 권한다. 조용한 화면에서만 */}
      {!inRoom && !fresh && (page === 'today' || page === 'home' || page === 'goals' || (page === 'me' && !params[0])) && <SyncNudgeHost />}
      {/* 안드로이드 브라우저면 홈 화면에 추가하는 법을 한 번만 */}
      {!inRoom && !fresh && (page === 'today' || page === 'home' || page === 'goals') && <InstallNudge />}
      <main className="main">
        <div key={`${page}/${params[0] ?? ''}`} className="route">
          <RouteBoundary>
            <Suspense fallback={null}>{body}</Suspense>
          </RouteBoundary>
        </div>
      </main>
      {!inRoom && (
        <nav className="tabbar" aria-label="주요 화면">
          {/* 고른 탭 뒤의 판. 탭이 바뀌면 미끄러져 옮겨 간다 */}
          {activeIdx >= 0 && <span className="tabbar-thumb" aria-hidden style={{ '--tab': activeIdx } as React.CSSProperties} />}
          {TABS.map((t) => (
            <a key={t.key} href={`#/${t.key}`} className={active === t.key ? 'on' : ''} aria-current={active === t.key ? 'page' : undefined}>
              <t.icon size={22} strokeWidth={2.3} />
              <span>{t.label}</span>
            </a>
          ))}
        </nav>
      )}
      <Toaster />
      <LevelUp />
      <TiredSheet />
    </div>
  );
}
