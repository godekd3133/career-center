import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { applyTheme, watchSystemTheme } from './lib/theme.ts';
import { autoSync } from './lib/sync.ts';

// 첫 화면이 그려지기 전에 테마를 맞춘다 (깜빡임 방지)
applyTheme();
watchSystemTheme();

// 모바일 앱처럼 웹 화면과 API 서버가 다른 주소에 있을 때: /api 요청을 VITE_API_BASE로 보낸다
const API_BASE = import.meta.env.VITE_API_BASE as string | undefined;
if (API_BASE) {
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => (typeof input === 'string' && input.startsWith('/api/') ? original(API_BASE.replace(/\/$/, '') + input, init) : original(input, init));
}

// 기기 간 동기화를 켜 둔 기기면 자동으로 맞춘다
autoSync();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
