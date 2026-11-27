import { CountUp } from './CountUp.tsx';
import '../statTiles.css';

export interface StatTile {
  /** 큰 숫자. 글자도 된다 ("D-2") */
  value: number | string;
  label: string;
  /** 숫자 색. 기본은 보라 */
  tone?: 'primary' | 'mint' | 'pink' | 'ink';
}

/**
 * 숫자 칸 묶음. 칸 수에 맞춰 줄을 나눠서 한 칸만 혼자 떨어지지 않게 한다.
 * 1~4칸은 한 줄, 5칸은 3+2, 6칸은 3+3, 7칸 이상은 4칸씩.
 * 좁은 곳(320px 아래)에서 4칸은 2+2, 3칸은 그대로 한 줄.
 */
export function StatTiles({ items, className = '', size = 'md' }: { items: StatTile[]; className?: string; size?: 'sm' | 'md' }) {
  if (!items.length) return null;
  const n = items.length;
  const cols = n <= 4 ? n : n === 5 || n === 6 ? 3 : 4;
  return (
    <div className={`stat-tiles stat-tiles--${size} ${className}`} data-n={n}>
      <ul className="stat-tiles-grid" style={{ ['--cols' as string]: cols }}>
        {items.map((s) => (
          <li key={s.label} className={`stat-tile ${s.tone ? `stat-tile--${s.tone}` : ''}`}>
            <strong>{typeof s.value === 'number' ? <CountUp value={s.value} /> : s.value}</strong>
            <span>{s.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
