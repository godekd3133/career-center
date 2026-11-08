import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';
import { applyTheme, watchSystemTheme } from './lib/theme.ts';
import { autoSync } from './lib/sync.ts';
import { openRecords, tidyGoals } from './lib/store.ts';
import { toast } from './lib/celebrate.ts';

// 앱(휴대폰 앱 래퍼) 안에서는 웹처럼 확대되거나 옆으로 밀리지 않게, 확대를 막고 앱 표시를 단다
const native = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() || /Electron/.test(navigator.userAgent);
if (native) {
  document.documentElement.classList.add('native');
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  // iOS 핀치 확대 막기 (사파리 계열은 viewport만으로는 막히지 않는다)
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
import { registerServiceWorker } from './lib/offline.ts';
import { startMotion } from './lib/motion.ts';

// 첫 화면이 그려지기 전에 테마를 맞춘다 (깜빡임 방지)
applyTheme();
watchSystemTheme();

// 모바일 앱처럼 웹 화면과 API 서버가 다른 주소에 있을 때: /api 요청을 VITE_API_BASE로 보낸다
const API_BASE = import.meta.env.VITE_API_BASE as string | undefined;
if (API_BASE) {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => (typeof input === 'string' && input.startsWith('/api/') ? original(API_BASE.replace(/\/$/, '') + input, init) : original(input, init));
}

// 기록 저장소(IndexedDB)를 연 뒤에 기록을 읽는 일을 시작한다. 처음이면 localStorage의 기록을 옮긴다
const ready = openRecords().then(({ unavailable }) => {
  // 예전에 저장한 목표를 다듬는다 (직무 앞 [신입] 꼬리표 등)
  tidyGoals();
  // 기기 간 동기화를 켜 둔 기기면 자동으로 맞춘다
  autoSync();
  if (unavailable) setTimeout(() => toast('기록을 불러오지 못했어요', '앱을 완전히 닫았다가 다시 열어 주세요. 기록은 이 기기에 그대로 있어요.'), 800);
});

// 연결이 없어도 앱과 기록을 볼 수 있게 화면을 기기에 저장해 둔다
registerServiceWorker();

// 탭이 미끄러지고, 아래 카드가 떠오르고, 앱 안에서는 누를 때 가볍게 떨린다
startMotion();

void ready.then(() =>
  createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
);
