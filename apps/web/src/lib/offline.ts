/**
 * 오프라인 실행: 운영 빌드에서 서비스 워커를 등록해 앱 화면을 기기에 저장해 둔다.
 * 개발 서버(HMR)와 휴대폰 앱 래퍼(파일을 앱에 같이 넣어 배포)에서는 등록하지 않는다.
 */
const isNative = () => !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || isNative()) return;
  const sw = navigator.serviceWorker;

  // 알림을 누르면 서비스 워커가 창을 앞으로 가져온 뒤 이동할 주소를 보낸다
  sw.addEventListener('message', (e: MessageEvent<{ type?: string; url?: string }>) => {
    if (e.data?.type !== 'navigate' || typeof e.data.url !== 'string') return;
    const u = new URL(e.data.url, location.origin);
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname && u.search === location.search) location.hash = u.hash;
    else location.assign(u.href);
  });

  window.addEventListener('load', () => {
    sw.register('/sw.js')
      .then(() => sw.ready)
      .then((reg) => {
        // 서비스 워커가 붙기 전에 받은 그림과 글꼴도 저장해 두게 알려 준다
        const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith(`${location.origin}/assets/`));
        reg.active?.postMessage({ type: 'cache-urls', urls });
      })
      .catch(() => undefined);
  });
}
