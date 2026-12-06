import { useEffect, useState } from 'react';
import { switchTabThen } from './motion.ts';

/**
 * 화면을 떠나기 전에 물어볼 일이 있는 화면(면접 녹음, 평가 기다림)이 등록한다.
 * 물어볼 말을 돌려주면 떠나기 전에 묻고, null이면 그냥 보낸다.
 */
type Blocker = () => string | null;
const blockers = new Set<Blocker>();
let currentHash = typeof window === 'undefined' ? '' : window.location.hash;
// go(path, { force: true })처럼 이미 물어본 이동은 한 번 그냥 보낸다
let skipOnce = false;

/** 떠나기 전에 물어볼 화면을 등록한다. 돌려주는 함수를 부르면 풀린다 */
export function blockLeave(blocker: Blocker): () => void {
  blockers.add(blocker);
  return () => {
    blockers.delete(blocker);
  };
}

/** 지금 화면을 떠나도 되는지. 물어볼 화면이 있으면 묻고, 사용자의 답을 돌려준다 */
export function confirmLeave(): boolean {
  for (const b of blockers) {
    const message = b();
    if (message && !window.confirm(message)) return false;
  }
  return true;
}

if (typeof window !== 'undefined') {
  // 다른 hashchange보다 먼저 듣는다 (이 파일은 App보다 먼저 불러온다). 막으면 뒤의 리스너는 신호를 못 받는다
  window.addEventListener('hashchange', (e) => {
    const next = window.location.hash;
    if (skipOnce || blockers.size === 0 || confirmLeave()) {
      skipOnce = false;
      currentHash = next;
      return;
    }
    // 떠나지 않기로 했으면 주소를 되돌린다. pushState는 hashchange를 다시 보내지 않는다
    e.stopImmediatePropagation();
    history.pushState(history.state, '', `${location.pathname}${location.search}${currentHash || '#/'}`);
  });
}

const APP_NAME = '커리어센터';
/** 탭 제목에 쓰는 화면 이름. 앞의 두 칸, 없으면 첫 칸으로 찾는다 */
const SCREEN_NAMES: Record<string, string> = {
  home: '오늘',
  today: '오늘',
  start: '시작하기',
  'start/warmup': '첫 연습',
  'start/resume': '이력서 만들기',
  goals: '목표',
  goal: '목표',
  'goal/new': '새 목표',
  interview: '모의면접',
  mock: '모의면접',
  debate: '토론면접',
  roleplay: '상황면접',
  morning: '면접 당일 아침',
  report: '모의면접 결과',
  retro: '이번 지원 돌아보기',
  practice: '면접 연습',
  'practice/personality': '인성검사',
  'practice/aptitude': '적성검사',
  'practice/pace': '말하기 훈련',
  'practice/numbers': '성과 숫자 털기',
  'practice/salary': '연봉 이야기 연습',
  'practice/code': '기술면접',
  'practice/screens': '포트폴리오 면접',
  'practice/foreign': '외국인 지원자 질문',
  'practice/story': '내 경험을 1분 말로',
  'practice/group': '조별 인성면접',
  'practice/speaking': '말하기 습관 훈련',
  'practice/situations': '직무와 상황별 연습',
  'practice/tests': '인적성 검사 준비',
  me: '나',
  'me/cards': '경험 카드',
  'me/discover': '대화로 경험 찾기',
  'me/import': '내 서류로 경험 채우기',
  'me/weakness': '약점 지도',
  'me/results': '지원 기록',
  'me/avatar': '햄스터 꾸미기',
  'me/profile': '내 정보와 서류',
  'me/resume': '이력서 디자인',
  'me/growth': '성장 기록',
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

/** 브라우저 탭 제목: "화면 이름 | 커리어센터" */
export function documentTitle(route: string[]): string {
  const name = SCREEN_NAMES[route.slice(0, 2).join('/')] ?? SCREEN_NAMES[route[0]];
  return name ? `${name} | ${APP_NAME}` : APP_NAME;
}

/**
 * 화면을 옮기면 스크린 리더와 키보드가 새 화면 처음부터 시작하게 큰 제목으로 초점을 옮긴다.
 * 화면 코드는 나중에 받아질 수 있어 제목이 나타날 때까지 잠깐 기다린다
 */
function focusHeading() {
  let tries = 0;
  // 옮기기 전 화면에서 누른 링크 같은 것. 새 화면이 스스로 입력칸에 초점을 줬을 때만 그대로 둔다
  const before = document.activeElement;
  const look = () => {
    const h1 = document.querySelector<HTMLElement>('.route h1, main h1');
    if (!h1) {
      if (++tries < 60) window.setTimeout(look, 50);
      return;
    }
    const active = document.activeElement;
    if (active && active !== before && active !== document.body && active.isConnected && document.querySelector('main')?.contains(active)) return;
    if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
    h1.focus({ preventScroll: true });
  };
  window.setTimeout(look, 0);
}

/** 해시 라우터: 정적 호스팅·PWA·앱 래퍼(WebView) 어디서나 같은 주소 체계를 쓰기 위해 */
export function useRoute(): string[] {
  const parse = () => (window.location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    document.title = documentTitle(parse());
    const on = () => {
      const next = parse();
      setRoute(next);
      document.title = documentTitle(next);
      window.scrollTo(0, 0);
      focusHeading();
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** 연습 탭에 속한 방 (모의면접, 토론, 역할극). 방 안에서는 탭 줄을 숨긴다 */
const PRACTICE_ROOM = /^(interview|mock|debate|roleplay)\//;

/**
 * 화면을 옮긴다. force는 이미 떠날지 물어본 뒤라서 다시 묻지 않을 때.
 * 다른 탭(목표, 오늘)에서 연습 탭의 방으로 들어가면, 아래 탭이 연습으로 옮겨 가는 것을 먼저 보여 준다
 */
export const go = (path: string, opts?: { force?: boolean }) => {
  const move = () => {
    const next = `#/${path}`;
    if (opts?.force && window.location.hash !== next) skipOnce = true;
    window.location.hash = `/${path}`;
  };
  if (PRACTICE_ROOM.test(path)) switchTabThen('practice', move);
  else move();
};
