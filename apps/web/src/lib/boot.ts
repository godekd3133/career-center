/**
 * 앱을 처음 열 때의 로딩 화면. index.html에 미리 그려 둔 #boot를 단계마다 바꾸고, 다 되면 걷어 낸다.
 * 화면에 들어간 뒤에 하나씩 늦게 뜨던 것(맞는 공고, 다른 화면 코드, 햄스터와 회사 로고 그림)을 여기서 미리 받는다.
 * 오래 걸리는 단계는 정해 둔 시간만 기다리고, 나머지는 화면을 연 뒤에도 이어서 받는다.
 */

const box = () => document.getElementById('boot');

/** 지금 하는 일과 얼마나 됐는지 (0~1) */
export function bootStep(text: string, done: number) {
  const el = box();
  if (!el) return;
  const label = el.querySelector('.boot-step');
  if (label) label.textContent = text;
  el.querySelector<HTMLElement>('.boot-fill')?.style.setProperty('width', `${Math.round(done * 100)}%`);
}

/** 일을 기다리되 ms가 지나면 더 기다리지 않는다 */
export function capped(work: Promise<unknown>, ms: number) {
  return Promise.race([work.catch(() => undefined), new Promise((r) => setTimeout(r, ms))]);
}

/** 첫 화면에 보이는 그림이 다 그려질 때까지 기다린다 (화면 밖에 있는 그림은 기다리지 않는다) */
export function screenImages(root: HTMLElement) {
  const tall = window.innerHeight;
  const imgs = [...root.querySelectorAll('img')].filter((img) => {
    if (img.complete) return false;
    const r = img.getBoundingClientRect();
    return r.bottom > 0 && r.top < tall;
  });
  // 회사 로고처럼 없을 수도 있는 그림은 실패해도 기다림을 끝낸다
  return Promise.all(imgs.map((img) => new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); })));
}

/** 로딩 화면을 걷어 낸다. 너무 빨리 끝나면 깜빡이기만 해서 잠깐은 보여 준다 */
export async function bootDone(startedAt: number) {
  const el = box();
  if (!el) return;
  bootStep('다 됐어요', 1);
  const wait = 450 - (performance.now() - startedAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  el.classList.add('boot-out');
  setTimeout(() => el.remove(), 400);
}
