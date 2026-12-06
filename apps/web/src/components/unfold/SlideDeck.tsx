import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import './unfold.css';

export type Slide = { key: string; /** 점 아래나 위 칩에 쓰는 짧은 이름 */ label?: ReactNode; body: ReactNode };

/**
 * 책장처럼 한 장씩 넘겨 보는 묶음. 길게 늘어놓던 카드를 한 번에 한 장만 보여 주고,
 * 옆으로 밀거나 화살표, 위 칩으로 넘긴다. 높이는 지금 장에 맞춘다.
 * printAll이면 인쇄할 때 모든 장을 차례로 펼친다
 */
export function SlideDeck({ slides, label, chips = false, start = 0, printAll = false, className = '' }: { slides: Slide[]; label: string; chips?: boolean; start?: number; printAll?: boolean; className?: string }) {
  const [i, setI] = useState(Math.min(start, Math.max(0, slides.length - 1)));
  const [dir, setDir] = useState<1 | -1>(1);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  if (!slides.length) return null;
  const goTo = (k: number) => {
    if (k < 0 || k >= slides.length || k === i) return;
    setDir(k > i ? 1 : -1);
    setI(k);
    // 아래로 내려 읽다가 넘기면 새 장의 맨 위로
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const cur = slides[i];
  return (
    <div
      ref={top}
      className={`deck ${className}`}
      role="region"
      aria-roledescription="넘겨 보기"
      aria-label={label}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') goTo(i + 1);
        if (e.key === 'ArrowLeft') goTo(i - 1);
      }}
    >
      {chips && slides.length > 1 && (
        <div className="deck-chips" role="tablist" aria-label={`${label} 고르기`}>
          {slides.map((s, k) => (
            <button key={s.key} role="tab" aria-selected={k === i} className={`deck-chip ${k === i ? 'on' : ''}`} onClick={() => goTo(k)}>
              {s.label ?? k + 1}
            </button>
          ))}
        </div>
      )}
      <div
        className="deck-stage"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const t = touch.current;
          touch.current = null;
          if (!t) return;
          const dx = e.changedTouches[0].clientX - t.x;
          const dy = e.changedTouches[0].clientY - t.y;
          // 세로로 스크롤한 것은 넘김으로 치지 않는다
          if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          goTo(dx < 0 ? i + 1 : i - 1);
        }}
      >
        <div key={cur.key} className={`deck-page ${dir > 0 ? 'from-right' : 'from-left'}`} aria-live="polite">
          {cur.body}
        </div>
      </div>
      {/* 위 칩이 있으면 넘기는 방법은 칩과 밀기만 둔다 */}
      {slides.length > 1 && !chips && (
        <div className="deck-nav">
          <button className="deck-arrow" aria-label="이전" disabled={i === 0} onClick={() => goTo(i - 1)}>
            <ChevronLeft size={20} />
          </button>
          <div className="deck-dots" aria-hidden>
            {slides.map((s, k) => (
              <span key={s.key} className={k === i ? 'on' : ''} />
            ))}
          </div>
          <span className="deck-count small muted">
            {i + 1} / {slides.length}
          </span>
          <button className="deck-arrow" aria-label="다음" disabled={i === slides.length - 1} onClick={() => goTo(i + 1)}>
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      {printAll && (
        <div className="deck-print">
          {slides.map((s) => (
            <div key={s.key}>{s.body}</div>
          ))}
        </div>
      )}
    </div>
  );
}
