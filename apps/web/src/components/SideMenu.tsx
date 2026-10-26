import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useJourney } from '../lib/journey.ts';
import { avatarSrc, DEFAULT_AVATAR } from './Character.tsx';

export const MAIN_TABS = [
  { key: 'today', label: '오늘' },
  { key: 'goals', label: '목표' },
  { key: 'practice', label: '연습' },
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
 */
export function SideMenu({ open, onClose, active, path }: { open: boolean; onClose: () => void; active: string; path: string }) {
  const j = useJourney();
  const look = (j.avatar ?? DEFAULT_AVATAR).look;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const link = (href: string, label: string, on: boolean) => (
    <a key={href} href={href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined} onClick={onClose}>
      {label}
    </a>
  );
  return (
    <>
      <div className={`side-backdrop ${open ? 'open' : ''}`} onClick={onClose} aria-hidden />
      <aside className={`side ${open ? 'open' : ''}`} aria-label="메뉴">
        <button className="side-close" onClick={onClose} aria-label="메뉴 닫기">
          <X size={22} />
        </button>
        <a href="#/me/avatar" className="side-me" onClick={onClose}>
          <img src={avatarSrc(look, j.level.stage)} alt="" />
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
        <div className="side-bottom">{link('#/me/settings', '설정', path === 'me/settings')}</div>
      </aside>
    </>
  );
}
