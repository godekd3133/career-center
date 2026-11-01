import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// 창 위에 창이 뜨면 맨 위 창만 Esc와 Tab을 받는다
const stack: HTMLElement[] = [];

/** 창 안의 닫기 버튼이 쓰는 닫기: 내려가는 움직임을 보여 준 뒤 닫는다 */
const CloseContext = createContext<(() => void) | null>(null);
export const useDialogClose = () => useContext(CloseContext);
const CLOSE_MS = 200;

/**
 * 공용 창. 열면 안쪽으로 초점을 옮기고, Tab은 안에서만 돌고, Esc로 닫고, 닫으면 연 자리로 초점을 돌려준다.
 * backdrop은 바깥 덮개, className은 창 본문의 클래스다.
 */
export function Dialog({
  label,
  onClose,
  backdrop,
  className,
  closeOnBackdrop = false,
  children,
}: {
  label: string;
  onClose?: () => void;
  backdrop: string;
  className: string;
  closeOnBackdrop?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const rawClose = useRef(onClose);
  rawClose.current = onClose;
  // 닫을 때 덮개와 창이 사라지는 움직임을 잠깐 보여 준다
  const close = useCallback(() => {
    const done = rawClose.current;
    if (!done || closing.current) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !wrapRef.current) return done();
    closing.current = true;
    wrapRef.current.classList.add('closing');
    setTimeout(done, CLOSE_MS);
  }, []);
  const closeRef = useRef<(() => void) | undefined>(onClose ? close : undefined);
  closeRef.current = onClose ? close : undefined;

  // 아래에서 올라오는 창(.sheet, .picker)은 아래로 끌어내려 닫을 수 있다
  useEffect(() => {
    const el = ref.current;
    const wrap = wrapRef.current;
    if (!el || !wrap || !/\b(sheet|picker)\b/.test(className)) return;
    let active = false;
    let dragging = false;
    let startY = 0;
    let startT = 0;
    let dy = 0;
    const begin = (y: number, target: EventTarget | null) => {
      // 창 안을 스크롤한 상태면 손잡이와 제목에서만 끌 수 있다
      const onHandle = !!(target as HTMLElement | null)?.closest?.('.sheet-grip, .sheet-head, .picker-head');
      if (el.scrollTop > 0 && !onHandle) return;
      active = true;
      dragging = false;
      startY = y;
      startT = performance.now();
      dy = 0;
    };
    const move = (y: number, e: Event) => {
      if (!active) return;
      const d = y - startY;
      if (!dragging) {
        if (d < -4) return void (active = false);
        if (d < 8) return;
        dragging = true;
        el.style.transition = 'none';
        el.style.animation = 'none';
      }
      if (e.cancelable) e.preventDefault();
      // 많이 끌수록 덜 따라오게
      dy = d < 0 ? 0 : d;
      el.style.transform = `translateY(${dy}px)`;
      wrap.style.opacity = String(Math.max(0.35, 1 - dy / 600));
    };
    const end = () => {
      if (!active) return;
      active = false;
      if (!dragging) return;
      const speed = dy / Math.max(1, performance.now() - startT);
      if (dy > 120 || speed > 0.6) {
        if (!rawClose.current || closing.current) return;
        closing.current = true;
        el.style.transition = 'transform 0.22s ease-in';
        el.style.transform = 'translateY(105%)';
        wrap.style.transition = 'opacity 0.22s ease-in';
        wrap.style.opacity = '0';
        setTimeout(() => rawClose.current?.(), 220);
      } else {
        el.style.transition = 'transform 0.35s cubic-bezier(0.3, 1.3, 0.5, 1)';
        el.style.transform = '';
        wrap.style.transition = 'opacity 0.3s';
        wrap.style.opacity = '';
      }
    };
    const ts = (e: TouchEvent) => begin(e.touches[0].clientY, e.target);
    const tm = (e: TouchEvent) => move(e.touches[0].clientY, e);
    // 마우스는 손잡이와 제목에서만 (글 선택을 막지 않게)
    const md = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.sheet-grip, .sheet-head, .picker-head')) begin(e.clientY, e.target);
    };
    const mm = (e: MouseEvent) => move(e.clientY, e);
    el.addEventListener('touchstart', ts, { passive: true });
    el.addEventListener('touchmove', tm, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    el.addEventListener('mousedown', md);
    window.addEventListener('mousemove', mm);
    window.addEventListener('mouseup', end);
    return () => {
      el.removeEventListener('touchstart', ts);
      el.removeEventListener('touchmove', tm);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      el.removeEventListener('mousedown', md);
      window.removeEventListener('mousemove', mm);
      window.removeEventListener('mouseup', end);
    };
  }, [className]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opener = document.activeElement as HTMLElement | null;
    stack.push(el);
    const first = el.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el).focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== el) return;
      if (e.key === 'Escape' && closeRef.current) {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!items.length) {
        e.preventDefault();
        el.focus();
        return;
      }
      const head = items[0];
      const tail = items[items.length - 1];
      const now = document.activeElement;
      if (e.shiftKey && (now === head || now === el || !el.contains(now))) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (now === tail || !el.contains(now))) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(el), 1);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div ref={wrapRef} className={backdrop} onClick={closeOnBackdrop && onClose ? close : undefined}>
      <div ref={ref} className={className} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <CloseContext.Provider value={onClose ? close : null}>{children}</CloseContext.Provider>
      </div>
    </div>,
    document.body,
  );
}

/** 창 안의 닫기 버튼 (닫는 움직임을 보여 준 뒤 닫는다) */
export function DialogCloseButton({ className, label = '닫기', children }: { className?: string; label?: string; children: ReactNode }) {
  const close = useDialogClose();
  return (
    <button className={className} onClick={() => close?.()} aria-label={label}>
      {children}
    </button>
  );
}
