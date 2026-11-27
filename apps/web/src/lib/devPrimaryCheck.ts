/**
 * 개발 모드 전용: 화면에 보이는 주 버튼(.btn--primary)이 둘 이상이면 콘솔에 알린다 (제품-원칙 화면 규칙 1).
 * main.tsx가 import.meta.env.DEV일 때만 동적으로 불러서 일반 빌드에는 들어가지 않는다.
 * 대화 상자가 열려 있으면 그 상자 안만 센다. 같은 화면에서 같은 버튼 묶음은 한 번만 알린다.
 */
export function watchPrimaryButtons(root: HTMLElement) {
  const told = new Set<string>();
  let timer = 0;
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const check = () => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter(visible);
    const scope = dialogs[dialogs.length - 1] ?? root;
    const found = [...scope.querySelectorAll('.btn--primary')].filter(visible);
    if (found.length < 2) return;
    const labels = found.map((el) => (el.textContent ?? '').trim().slice(0, 30));
    const key = `${location.hash} ${labels.join('|')}`;
    if (told.has(key)) return;
    told.add(key);
    console.warn(`[주 버튼 ${found.length}개] ${location.hash || '#/'} 화면에 주 버튼은 하나만 둬요 (docs/wiki/제품-원칙.md 화면 규칙 1):`, labels, found);
  };
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(check, 500);
  };
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
  window.addEventListener('hashchange', schedule);
  schedule();
}
