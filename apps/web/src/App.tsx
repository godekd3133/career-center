import { useRoute, go } from './lib/router.ts';
import { HomePage } from './pages/Home.tsx';
import { OnboardingPage } from './pages/Onboarding.tsx';
import { SetupPage } from './pages/Setup.tsx';
import { InterviewPage } from './pages/Interview.tsx';
import { ReportPage } from './pages/Report.tsx';
import { PersonalityPage } from './pages/Personality.tsx';
import { AptitudePage } from './pages/Aptitude.tsx';
import { SettingsPage } from './pages/Settings.tsx';

const NAV = [
  { path: 'home', label: '홈', icon: '◎' },
  { path: 'setup', label: '모의면접', icon: '🎙' },
  { path: 'tests', label: '인적성', icon: '✎' },
  { path: 'profile', label: '내 정보', icon: '☺' },
  { path: 'settings', label: '설정', icon: '⚙' },
];

export function App() {
  const [page, ...params] = useRoute();
  const inRoom = page === 'interview';

  let body;
  switch (page) {
    case 'profile':
      body = <OnboardingPage />;
      break;
    case 'setup':
      body = <SetupPage />;
      break;
    case 'interview':
      body = <InterviewPage sessionId={params[0]} />;
      break;
    case 'report':
      body = <ReportPage sessionId={params[0]} />;
      break;
    case 'tests':
      body = params[0] === 'personality' ? <PersonalityPage /> : params[0] === 'aptitude' ? <AptitudePage /> : <TestsHub />;
      break;
    case 'settings':
      body = <SettingsPage />;
      break;
    default:
      body = <HomePage />;
  }

  return (
    <div className={`shell ${inRoom ? 'shell--room' : ''}`}>
      {!inRoom && (
        <header className="topbar">
          <button className="brand" onClick={() => go('home')}>
            <img src="/icon.svg" alt="" width={28} height={28} />
            <span>커리어센터</span>
          </button>
          <nav className="nav">
            {NAV.map((n) => (
              <a key={n.path} href={`#/${n.path}`} className={page === n.path || (n.path === 'tests' && page === 'tests') ? 'active' : ''}>
                <span className="nav-icon" aria-hidden>{n.icon}</span>
                <span>{n.label}</span>
              </a>
            ))}
          </nav>
        </header>
      )}
      <main className="main">{body}</main>
    </div>
  );
}

function TestsHub() {
  return (
    <div className="page">
      <h1>인적성 연습</h1>
      <p className="lead">면접 전 단계의 인성검사·적성검사를 실제와 비슷한 시간 압박 속에서 연습합니다.</p>
      <div className="grid2">
        <a className="card card--link" href="#/tests/personality">
          <div className="eyebrow">인성검사 · 약 4분</div>
          <h2>일관성 있게 답하고 있나요?</h2>
          <p>40문항 리커트 척도. 6개 성향 점수와 함께 응답 일관성, 과장 응답, 응답 속도를 확인합니다.</p>
        </a>
        <a className="card card--link" href="#/tests/aptitude">
          <div className="eyebrow">적성검사 · 12문항 · 12분</div>
          <h2>수리·추리 감 잡기</h2>
          <p>수열 추리, 응용 수리, 자료 해석, 언어 추리를 매번 새로 생성합니다. 유형별 정답률과 문항당 시간을 봅니다.</p>
        </a>
      </div>
    </div>
  );
}
