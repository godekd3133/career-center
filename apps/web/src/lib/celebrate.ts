/** 축하 연출: 햄스터 토스트와 꽃가루. 어디서든 부를 수 있게 이벤트로 보낸다 */

export interface ToastMsg {
  id: number;
  text: string;
  sub?: string;
  /** 토스트 안의 버튼 (되돌리기 등) */
  action?: { label: string; run: () => void };
  /** 떠 있는 시간(ms) */
  ms?: number;
}

let seq = 0;
export function toast(text: string, sub?: string, opts: Pick<ToastMsg, 'action' | 'ms'> = {}) {
  window.dispatchEvent(new CustomEvent<ToastMsg>('cc-toast', { detail: { id: ++seq, text, sub, ...opts } }));
}

const COLORS = ['#7c5cff', '#ff7bac', '#ffc23d', '#2fc69c', '#4fb3ff', '#ff8a65'];

/** 화면 위에서 꽃가루가 떨어진다. 움직임 줄이기 설정이면 생략 */
export function confetti(count = 70) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = COLORS[i % COLORS.length];
    p.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
    p.style.animationDelay = `${Math.random() * 0.4}s`;
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    if (i % 3 === 0) p.style.borderRadius = '50%';
    layer.appendChild(p);
  }
  document.body.appendChild(layer);
  window.setTimeout(() => layer.remove(), 3600);
}
