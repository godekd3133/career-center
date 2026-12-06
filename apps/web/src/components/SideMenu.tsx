import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useJourney } from '../lib/journey.ts';
import { assetImg, avatarSrc, DEFAULT_AVATAR } from './Character.tsx';
import { FOCUSABLE } from './Dialog.tsx';

const WIDE = '(min-width: 1100px)';

/** 넓은 화면인지. 옆 메뉴가 늘 보이는 너비다 */
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

export const MAIN_TABS = [
  { key: 'today', label: '오늘' },
  { key: 'goals', label: '목표' },
  { key: 'practice', label: '면접' },
  { key: 'me', label: '나' },
] as const;

const JOBS = [
  { href: '#/jobs', label: '채용공고' },
  { href: '#/inbox', label: '알림함' },
];

const MORE = [
  { href: '#/me/cards', label: '경험 카드' },
  { href: '#/me/weakness', label: '약점 지도' },
  { href: '#/me/results', label: '지원 기록' },
  { href: '#/me/avatar', label: '햄스터 꾸미기' },
  { href: '#/me/profile', label: '내 정보와 서류' },
];

/**
 * 옆 메뉴. 넓은 화면에서는 늘 보이고, 좁은 화면에서는 메뉴 버튼으로 연다.
 * 설정은 맨 아래에 따로 둔다.
 * 좁은 화면에서 닫혀 있으면 inert로 Tab 순서에서 빼고, 열면 안으로 초점을 옮겨 가두고, 닫으면 메뉴 버튼으로 돌려준다.
 */
export function SideMenu({ open, onClose, active, path }: { open: boolean; onClose: () => void; active: string; path: string }) {
  const j = useJourney();
  const look = (j.avatar ?? DEFAULT_AVATAR).look;
  const wide = useWide();
  const ref = useRef<HTMLElement>(null);
  const modal = open && !wide;
  useEffect(() => {
    ref.current?.toggleAttribute('inert', !open && !wide);
  }, [open, wide]);
  useEffect(() => {
    const el = ref.current;
    if (!modal || !el) return;
    el.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const head = items[0];
      const tail = items[items.length - 1];
      const now = document.activeElement;
      if (e.shiftKey && (now === head || !el.contains(now))) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && (now === tail || !el.contains(now))) {
        e.preventDefault();
        head.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // 링크를 눌러 닫혀도 초점은 메뉴 버튼으로 돌아온다
      document.querySelector<HTMLElement>('.menu-btn')?.focus({ preventScroll: true });
    };
  }, [modal]);
  const link = (href: string, label: string, on: boolean) => (
    <a key={href} href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={onClose}>
      {label}
    </a>
  );
  return (
    <>
      <div className={`side-backdrop ${open ? 'open' : ''}`} onClick={onClose} aria-hidden />
      <aside ref={ref} id="side-menu" className={`side ${open ? 'open' : ''}`} aria-label="메뉴" aria-modal={modal || undefined} role={modal ? 'dialog' : undefined}>
        <button className="side-close" onClick={onClose} aria-label="메뉴 닫기">
          <X size={22} />
        </button>
        <a href="#/me/avatar" className="side-me" onClick={onClose}>
          <img {...assetImg(avatarSrc(look, j.level.stage), 54)} alt="" />
          <span>
            <strong>{j.profile.name || '내 햄스터'}</strong>
            <span className="small">
              Lv.{j.level.level} {j.level.stageName}
            </span>
          </span>
        </a>
        <nav className="side-group">{MAIN_TABS.map((t) => link(`#/${t.key}`, t.label, active === t.key && ![...MORE, ...JOBS].some((m) => m.href === `#/${path}`)))}</nav>
        <p className="side-title">공고</p>
        <nav className="side-group">{JOBS.map((m) => link(m.href, m.label, `#/${path}` === m.href))}</nav>
        <p className="side-title">내 기록</p>
        <nav className="side-group">{MORE.map((m) => link(m.href, m.label, `#/${path}` === m.href))}</nav>
        <div className="side-bottom">{link('#/me/settings', '설정', path.startsWith('me/settings'))}</div>
      </aside>
    </>
  );
}
