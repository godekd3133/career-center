import { useEffect, useRef, useState, type ReactNode } from 'react';
import { assetImg } from '../Character.tsx';
import './unfold.css';

export type RailCard = { key: string; title: string; sub?: ReactNode; sticker?: string; icon?: ReactNode; href?: string; onClick?: () => void; tag?: string };

/**
 * 옆으로 밀어 넘기는 카드 줄. 다음 카드가 살짝 보여서 더 있다는 걸 알 수 있다.
 * 할 일 여러 개를 세로로 쌓지 않고 한 줄에 둔다
 */
export function CardRail({ title, cards }: { title?: string; cards: RailCard[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const on = () => {
      const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1;
      setAt(Math.round(el.scrollLeft / (w + 12)));
    };
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);
  if (!cards.length) return null;
  return (
    <section className="rail">
      {title && <h2 className="menu-group-title">{title}</h2>}
      <div className="rail-track" ref={track}>
        {cards.map((c) => {
          const inner = (
            <>
              {c.tag && <span className="rail-tag">{c.tag}</span>}
              {c.sticker ? <img className="rail-pic" {...assetImg(c.sticker, 40)} alt="" aria-hidden loading="lazy" decoding="async" /> : c.icon ? <span className="rail-icon" aria-hidden>{c.icon}</span> : null}
              <strong>{c.title}</strong>
              {c.sub && <span className="rail-sub small muted">{c.sub}</span>}
            </>
          );
          return c.href ? (
            <a key={c.key} className="rail-card" href={c.href}>
              {inner}
            </a>
          ) : (
            <button key={c.key} type="button" className="rail-card" onClick={c.onClick}>
              {inner}
            </button>
          );
        })}
      </div>
      {cards.length > 1 && (
        <div className="deck-dots rail-dots" aria-hidden>
          {cards.map((c, k) => (
            <span key={c.key} className={k === at ? 'on' : ''} />
          ))}
        </div>
      )}
    </section>
  );
}
