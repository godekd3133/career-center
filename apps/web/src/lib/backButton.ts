/**
 * 안드로이드 뒤로 버튼. 그냥 두면 앱이 닫혀서 면접 중에 말하던 답이 사라진다.
 * 앱 안에서 지나온 화면이 있으면 그 화면으로 돌아가고, 처음 화면이면 앱을 닫지 않고 내려 둔다.
 * 면접 녹음이나 평가 중이면 router.ts의 blockLeave가 떠나기 전에 묻는다.
 * 앱이 넣어 주는 Capacitor.Plugins.App(@capacitor/app, platforms/mobile)을 쓴다. 웹은 @capacitor/core를 쓰지 않는다.
 */
import { confirmLeave } from './router.ts';

type AppPlugin = {
  addListener?: (event: 'backButton', cb: (e: { canGoBack: boolean }) => void) => unknown;
  minimizeApp?: () => Promise<void>;
};
type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { App?: AppPlugin };
};

export function listenBackButton() {
  const cap = (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== 'android') return;
  const app = cap.Plugins?.App;
  if (!app?.addListener) return;
  app.addListener('backButton', ({ canGoBack }) => {
    // 창(Dialog, 옆 메뉴)이 열려 있으면 화면을 옮기지 않고 그 창만 닫는다 (Escape를 누른 것처럼)
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (canGoBack) {
      // 주소가 바뀔 때 router.ts가 면접 중인지 보고 묻는다. 안 나가기로 하면 주소를 되돌린다
      history.back();
      return;
    }
    // 첫 화면: 앱을 닫는 대신 내려 둔다. 면접 중이면 먼저 묻는다
    if (!confirmLeave()) return;
    void app.minimizeApp?.().catch(() => undefined);
  });
}
