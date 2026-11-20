/**
 * 홈 화면에 추가(설치) 창. 크롬과 삼성 인터넷은 앱처럼 설치할 수 있을 때 beforeinstallprompt를 보낸다.
 * 화면이 그려지기 전에 올 수 있어서 시작할 때 미리 받아 두고, 안내 카드의 버튼이 그 창을 띄운다.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    // 브라우저 기본 띠 대신 우리 안내 카드에서 띄운다
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export const canPromptInstall = () => !!deferred;

export function onInstallChange(f: () => void): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** 설치 창을 띄운다. 설치했으면 true */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  await e.prompt();
  const { outcome } = await e.userChoice;
  notify();
  return outcome === 'accepted';
}

/** 홈 화면 앱으로 열렸는지 */
export const isStandalone = () => !!window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
