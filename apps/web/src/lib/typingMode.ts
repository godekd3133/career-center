/**
 * 휴대폰에서 글 칸을 누르면 키보드가 올라오면서 아래 탭 바도 함께 올라와 입력 칸을 가린다.
 * 터치 기기에서 글을 쓰는 동안에는 <html>에 kb-open 표시를 달아 탭 바를 숨긴다(styles.css).
 */
const TEXT_INPUT = /^(text|search|email|url|tel|number|password)$/;

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return TEXT_INPUT.test(el.type) && !el.readOnly && !el.disabled;
  return el instanceof HTMLElement && el.isContentEditable;
}

export function watchTyping() {
  if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return;
  const root = document.documentElement;
  const sync = () => root.classList.toggle('kb-open', isTextField(document.activeElement));
  document.addEventListener('focusin', sync);
  // 다른 칸으로 옮겨 갈 때 잠깐 비는 순간에 탭 바가 깜빡이지 않게 한 박자 늦게 본다
  document.addEventListener('focusout', () => window.setTimeout(sync, 50));
}
