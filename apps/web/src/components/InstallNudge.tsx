import { useEffect, useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { installBrowser, installNudgeDue, installSteps } from '@cc/core';
import { canPromptInstall, isStandalone, onInstallChange, promptInstall } from '../lib/install.ts';
import { toast } from '../lib/celebrate.ts';

/**
 * 안드로이드(갤럭시 등) 브라우저로 들어온 사람에게 홈 화면에 추가하는 법을 한 번만 알려 준다.
 * 크롬이나 삼성 인터넷이 설치 창을 띄울 수 있으면 버튼 하나, 아니면 누를 곳을 한 줄로 보여 준다.
 * 보여 준 기록은 이 기기에만 둔다.
 */

const SEEN_KEY = 'cc.installNudge.v1';
const native = () => !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() || /Electron/.test(navigator.userAgent);

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    // 기록을 남길 수 없으면 매번 보이게 되니 아예 보이지 않는다
    return true;
  }
}
function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* 다음에 보이지 않을 뿐이다 */
  }
}

export function InstallNudge() {
  const [open, setOpen] = useState(false);
  const [canPrompt, setCanPrompt] = useState(canPromptInstall);
  useEffect(() => onInstallChange(() => setCanPrompt(canPromptInstall())), []);
  useEffect(() => {
    if (!installNudgeDue({ userAgent: navigator.userAgent, standalone: isStandalone(), native: native(), seen: seen() })) return;
    // 들어오자마자 띄우지 않고, 다른 창이 떠 있지 않을 때 잠깐 뒤에
    const t = window.setTimeout(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      markSeen();
      setOpen(true);
    }, 4000);
    return () => window.clearTimeout(t);
  }, []);
  if (!open) return null;

  const install = async () => {
    const ok = await promptInstall().catch(() => false);
    setOpen(false);
    if (ok) toast('홈 화면에 올렸어요', '이제 아이콘을 누르면 바로 열려요. 설정에서 알림도 켤 수 있어요');
  };

  return (
    <aside className="install-nudge" role="status" aria-label="홈 화면에 추가하는 법">
      <Smartphone size={22} className="install-nudge-icon" aria-hidden />
      <div className="install-nudge-body">
        <strong>홈 화면에 올려 두면 앱처럼 열려요</strong>
        <p className="small muted">{canPrompt ? '매번 주소를 치지 않아도 되고, 연습 알림도 받을 수 있어요.' : installSteps(installBrowser(navigator.userAgent))}</p>
        {canPrompt && (
          <button className="btn btn--primary btn--sm" onClick={() => void install()}>
            홈 화면에 추가
          </button>
        )}
      </div>
      <button className="install-nudge-x" aria-label="닫기" onClick={() => setOpen(false)}>
        <X size={18} />
      </button>
    </aside>
  );
}
