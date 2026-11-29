import { installFakeServer } from './api.ts';
import './demo.css';

/**
 * 체험 빌드에서 앱 코드보다 먼저 실행된다 (vite.demo.config.ts가 index.html에 넣는다).
 * 서버 호출을 가짜로 바꾸고, 소리와 알림처럼 브라우저가 밖으로 내보낼 수 있는 기능을 끈다.
 */
installFakeServer();

const drop = (obj: object, key: string) => {
  try {
    delete (obj as Record<string, unknown>)[key];
  } catch {
    /* 지울 수 없는 브라우저도 앱 동작에는 지장이 없다 */
  }
};
// 서비스 워커와 푸시: 끈다
drop(Navigator.prototype, 'serviceWorker');
drop(window, 'PushManager');
// 음성 인식과 읽어 주기: 브라우저에 따라 외부 서버로 소리와 글을 보낼 수 있어서 끈다
for (const key of ['SpeechRecognition', 'webkitSpeechRecognition', 'speechSynthesis', 'SpeechSynthesisUtterance']) drop(window, key);
drop(Window.prototype, 'speechSynthesis');
// 마이크: 권한을 묻지 않고, 앱의 "글로 답하기" 흐름으로 넘어가게 한다
if (navigator.mediaDevices) {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('demo'), { name: 'NoMediaDevices' }));
}

try {
  // 처음에는 글로 답하기로 시작한다
  if (localStorage.getItem('cc.answerTyped') === null) localStorage.setItem('cc.answerTyped', '1');
} catch {
  /* 저장하지 못해도 화면에서 고를 수 있다 */
}

async function restart() {
  if (!window.confirm('체험 기록을 지우고 처음부터 다시 할까요?')) return;
  const [{ clearLocalData }, { kv }] = await Promise.all([import('../lib/store.ts'), import('../lib/kv.ts')]);
  clearLocalData();
  await kv.flush();
  window.location.hash = '#/start';
  window.location.reload();
}

function band() {
  const el = document.createElement('div');
  el.id = 'demo-band';
  el.innerHTML = '<span>예시 데이터로 체험 중이에요. AI 응답은 모두 미리 쓴 예시예요.</span>';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = '처음부터 다시 하기';
  btn.addEventListener('click', () => void restart());
  el.appendChild(btn);
  document.body.prepend(el);
}
if (document.body) band();
else document.addEventListener('DOMContentLoaded', band);
