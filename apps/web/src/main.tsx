import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';
import './textReveal.css';
import './boxes.css';
import { applyTheme, watchSystemTheme } from './lib/theme.ts';
import { autoSync } from './lib/sync.ts';
import { openRecords, readGoals, readInbox, readProfile, tidyGoals } from './lib/store.ts';
import { bootDone, bootStep, capped, screenImages } from './lib/boot.ts';
import { prefetchDetails, warmJobs } from './lib/jobs.ts';
import { toast } from './lib/celebrate.ts';
import { startPendingResume } from './lib/pendingResume.ts';

// 앱(휴대폰, 데스크톱 앱 래퍼) 안에서는 앱 표시를 단다
const mobileApp = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
if (mobileApp || /Electron/.test(navigator.userAgent)) document.documentElement.classList.add('native');
// 휴대폰 앱에서만 웹처럼 확대되거나 옆으로 밀리지 않게 확대를 막는다 (데스크톱 앱은 확대를 그대로 둔다)
if (mobileApp) {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  // iOS 핀치 확대 막기 (사파리 계열은 viewport만으로는 막히지 않는다)
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
import { registerServiceWorker } from './lib/offline.ts';
import { captureInstallPrompt } from './lib/install.ts';
import { listenNotificationTaps } from './lib/notify.ts';
import { startMotion } from './lib/motion.ts';
import { watchTyping } from './lib/typingMode.ts';
import { listenBackButton } from './lib/backButton.ts';

// 첫 화면이 그려지기 전에 테마를 맞춘다 (깜빡임 방지)
applyTheme();
watchSystemTheme();

// 모바일 앱처럼 웹 화면과 API 서버가 다른 주소에 있을 때: /api 요청을 VITE_API_BASE로 보낸다
const API_BASE = import.meta.env.VITE_API_BASE as string | undefined;
if (API_BASE) {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => (typeof input === 'string' && input.startsWith('/api/') ? original(API_BASE.replace(/\/$/, '') + input, init) : original(input, init));
}

const startedAt = performance.now();
bootStep('기록을 불러오고 있어요', 0.1);
// 기록 저장소(IndexedDB)를 연 뒤에 기록을 읽는 일을 시작한다. 처음이면 localStorage의 기록을 옮긴다
const ready = openRecords()
  // 페르소나 시연 환경(로컬 전용): VITE_CC_PERSONA=1(김지원), dev(신입 백엔드 이도윤), nahan(영업관리 나한이)일 때만 불러서 일반 빌드에는 들어가지 않는다 (persona/install.ts)
  .then(async (r) => (['1', 'dev', 'nahan'].includes(import.meta.env.VITE_CC_PERSONA) ? (await import('./persona/install.ts')).startPersona().then(() => r) : r))
  .then(({ unavailable }) => {
  // 예전에 저장한 목표를 다듬는다 (직무 앞 [신입] 꼬리표 등)
  tidyGoals();
  // 기기 간 동기화를 켜 둔 기기면 자동으로 맞춘다
  autoSync();
  // 연결이 끊긴 동안 한 답은 다시 연결되면(지금 열었을 때 포함) 저장된 녹음으로 이어서 받는다
  startPendingResume();
  if (unavailable) setTimeout(() => toast('기록을 불러오지 못했어요', '앱을 완전히 닫았다가 다시 열어 주세요. 기록은 이 기기에 그대로 있어요.'), 800);
});

// 연결이 없어도 앱과 기록을 볼 수 있게 화면을 기기에 저장해 둔다
registerServiceWorker();
// 안드로이드 크롬이 보내는 홈 화면 설치 창을 화면이 그려지기 전부터 받아 둔다
captureInstallPrompt();
// 휴대폰 앱에서 예약 알림을 누르면 그 알림의 화면으로 간다
listenNotificationTaps();

// 탭이 미끄러지고, 아래 카드가 떠오르고, 앱 안에서는 누를 때 가볍게 떨린다
startMotion();
// 안드로이드 뒤로 버튼: 앱을 닫지 않고 지나온 화면으로 돌아간다
listenBackButton();
// 휴대폰에서 글을 쓰는 동안 아래 탭 바를 숨긴다 (키보드와 함께 올라와 입력 칸을 가리지 않게)
watchTyping();

// 시작 로딩: 기록을 열면 바로 첫 화면을 그린다. 공고 받기는 그린 뒤 한가할 때 한다
const idle = (run: () => void, timeout: number) => {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(run, { timeout });
  else setTimeout(run, Math.min(timeout, 300));
};
void ready.then(async () => {
  bootStep('화면을 준비하고 있어요', 0.6);
  const root = document.getElementById('root')!;
  createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
  // 개발 모드에서만: 화면에 주 버튼이 둘 이상이면 콘솔에 알린다 (일반 빌드에서는 빠진다)
  if (import.meta.env.DEV) void import('./lib/devPrimaryCheck.ts').then((m) => m.watchPrimaryButtons(root));
  // 그린 뒤 바로 보이는 그림(햄스터, 배경)만 잠깐 기다린다. 그림이 늦게 떠서 깜빡이지 않을 만큼만
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
  bootStep('화면을 준비하고 있어요', 0.85);
  await capped(screenImages(root), 700);
  await bootDone(startedAt);
  // 맞는 공고와 알림함 공고 상세는 오래 걸릴 수 있어서 화면을 연 뒤 뒤에서 받는다 (다른 화면 코드는 App이 한가할 때 받는다)
  idle(() => void warmJobs(readProfile(), readGoals()).catch(() => undefined), 1500);
  idle(() => void prefetchDetails(readInbox().filter((i) => i.job).slice(0, 12).map((i) => i.job!.id)), 4000);
});
