/**
 * 공고 목록에서 시트로 이어지는 전환: 누른 줄의 로고와 직무 이름이 시트의 제자리로 날아간다.
 * 시트는 안을 스크롤하는 상자라 그 안의 요소를 밖에서 움직이면 잘리므로, 복제본을 화면 위에 띄워 옮긴다.
 */

interface From {
  mark: HTMLElement;
  title: HTMLElement;
  markRect: DOMRect;
  titleRect: DOMRect;
  at: number;
}
let from: From | null = null;

/** 줄을 누를 때: 어디서 출발하는지 기억한다 */
export function rememberFlight(row: HTMLElement) {
  const mark = row.querySelector<HTMLElement>('.co-mark');
  const title = row.querySelector<HTMLElement>('.job-role');
  if (!mark || !title) return;
  from = { mark, title, markRect: mark.getBoundingClientRect(), titleRect: title.getBoundingClientRect(), at: Date.now() };
}

const EASE = 'cubic-bezier(0.2, 0.9, 0.25, 1)';

function fly(source: HTMLElement, start: DOMRect, target: HTMLElement, ms: number, fade = false) {
  const end = target.getBoundingClientRect();
  if (!end.width || !start.width) return;
  const clone = source.cloneNode(true) as HTMLElement;
  const cs = getComputedStyle(source);
  Object.assign(clone.style, {
    position: 'fixed',
    left: `${start.left}px`,
    top: `${start.top}px`,
    width: `${start.width}px`,
    height: `${start.height}px`,
    margin: '0',
    zIndex: '200',
    pointerEvents: 'none',
    transformOrigin: 'top left',
    font: cs.font,
    color: cs.color,
  });
  document.body.appendChild(clone);
  target.style.visibility = 'hidden';
  const sx = end.width / start.width;
  const sy = end.height / start.height;
  const frames: Keyframe[] = [
    { transform: 'none', opacity: 1 },
    { transform: `translate(${end.left - start.left}px, ${end.top - start.top}px) scale(${sx}, ${fade ? sx : sy})`, opacity: fade ? 0 : 1 },
  ];
  const done = () => {
    clone.remove();
    target.style.visibility = '';
  };
  const anim = clone.animate(frames, { duration: ms, easing: EASE });
  anim.onfinish = done;
  anim.oncancel = done;
  // 무슨 일이 있어도 원래 요소는 다시 보이게
  setTimeout(done, ms + 200);
}

/** 시트가 막 열렸을 때: 기억해 둔 줄에서 시트 제목 자리로 날린다 */
export function playFlight(sheet: HTMLElement, mark: HTMLElement | null, title: HTMLElement | null) {
  const f = from;
  from = null;
  if (!f || Date.now() - f.at > 1500 || !mark || !title) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (!f.mark.isConnected) return false;
  // 도착 자리는 시트가 다 올라온 뒤의 자리로 잰다. 시트를 움직이기 시작한 뒤에 재면 그만큼 아래에 내려앉는다
  sheet.style.animation = 'none';
  fly(f.mark, f.markRect, mark, 420);
  // 직무 이름은 글자 크기가 달라서, 날아가며 시트의 제목으로 바뀐다
  fly(f.title, f.titleRect, title, 380, true);
  sheet.animate([{ transform: 'translateY(48px)', opacity: 0.5 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: EASE });
  title.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
  return true;
}
