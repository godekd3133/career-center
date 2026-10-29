import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// 창 위에 창이 뜨면 맨 위 창만 Esc와 Tab을 받는다
const stack: HTMLElement[] = [];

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
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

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
    <div className={backdrop} onClick={closeOnBackdrop ? onClose : undefined}>
      <div ref={ref} className={className} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
