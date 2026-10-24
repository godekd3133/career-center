import { useRoute } from './lib/router.ts';
import { TodayPage } from './pages/Today.tsx';
import { GoalNewPage, GoalsPage } from './pages/Goals.tsx';
import { GoalPage } from './pages/Goal.tsx';
import { InterviewPage } from './pages/Interview.tsx';
import { ReportPage } from './pages/Report.tsx';
import { PersonalityPage } from './pages/Personality.tsx';
import { AptitudePage } from './pages/Aptitude.tsx';
import { SettingsPage } from './pages/Settings.tsx';
import { OnboardingPage } from './pages/Onboarding.tsx';
import { DiscoverPage } from './pages/Discover.tsx';
import { AvatarPage, CardsPage, MePage, WeaknessPage } from './pages/Me.tsx';
import { PacePage, PracticeHub } from './pages/Practice.tsx';
import { Flag, PenLine, Sun, UserRound } from 'lucide-react';

/** 최상위 탭은 4개로 고정한다 (docs/UX.md) */
const TABS = [
  { key: 'today', label: '오늘', icon: Sun },
  { key: 'goals', label: '목표', icon: Flag },
  { key: 'practice', label: '연습', icon: PenLine },
  { key: 'me', label: '나', icon: UserRound },
] as const;

/** 경로가 어느 탭에 속하는지 */
function tabOf(page: string): string {
  if (page === 'goals' || page === 'goal' || page === 'report') return 'goals';
  if (page === 'practice') return 'practice';
  if (page === 'me') return 'me';
  return 'today';
}

export function App() {
  const [page, ...params] = useRoute();
  const inRoom = page === 'interview';

  let body;
  switch (page) {
    case 'goals':
      body = <GoalsPage />;
      break;
    case 'goal':
      body = params[0] === 'new' ? <GoalNewPage /> : <GoalPage goalId={params[0]} />;
      break;
    case 'interview':
      body = <InterviewPage sessionId={params[0]} />;
      break;
    case 'report':
      body = <ReportPage sessionId={params[0]} />;
      break;
    case 'practice':
      body = params[0] === 'personality' ? <PersonalityPage /> : params[0] === 'aptitude' ? <AptitudePage /> : params[0] === 'pace' ? <PacePage /> : <PracticeHub />;
      break;
    case 'me':
      body =
        params[0] === 'cards' ? <CardsPage /> :
        params[0] === 'discover' ? <DiscoverPage /> :
        params[0] === 'weakness' ? <WeaknessPage /> :
        params[0] === 'avatar' ? <AvatarPage /> :
        params[0] === 'profile' ? <OnboardingPage /> :
        params[0] === 'settings' ? <SettingsPage /> :
        <MePage />;
      break;
    default:
      body = <TodayPage />;
  }

  const active = tabOf(page);
  return (
    <div className={`shell ${inRoom ? 'shell--room' : ''}`}>
      {!inRoom && (
        <header className="topbar">
          <a className="brand" href="#/today">
            <img src="/icon.svg" alt="" width={28} height={28} />
            <span>커리어센터</span>
          </a>
          <nav className="nav">
            {TABS.map((t) => (
              <a key={t.key} href={`#/${t.key}`} className={active === t.key ? 'active' : ''} aria-current={active === t.key ? 'page' : undefined}>
                <span className="nav-icon">
                  <t.icon size={22} strokeWidth={2.4} />
                </span>
                <span>{t.label}</span>
              </a>
            ))}
          </nav>
        </header>
      )}
      <main className="main">{body}</main>
    </div>
  );
}
