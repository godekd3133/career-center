import { useEffect, useState } from 'react';
import type { GrowthLevel } from '@cc/core';
import { STAGE_NAMES } from './Character.tsx';

const STAGE_AT = [0, 60, 140, 230, 320];

/** 경험치 게이지: "~까지 n점" 같은 글 대신 게임처럼 차오르는 막대로 보여 준다 */
export function XpGauge({ level, className = '' }: { level: GrowthLevel; className?: string }) {
  const lo = STAGE_AT[level.stage];
  const hi = STAGE_AT[level.stage + 1] ?? lo + 100;
  const maxed = level.toNext <= 0 && !STAGE_AT[level.stage + 1];
  // 한 번 자란 단계는 내려가지 않아서, 점수가 그 단계 시작보다 낮을 수 있다
  const have = maxed ? hi - lo : Math.max(0, Math.min(hi - lo, level.total - lo));
  const progress = Math.round((have / (hi - lo)) * 100);
  const [bar, setBar] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setBar(progress), 150);
    return () => window.clearTimeout(t);
  }, [progress]);

  return (
    <div className={`xp ${className}`} role="progressbar" aria-label="다음 모습까지 경험치" aria-valuemin={0} aria-valuemax={hi - lo} aria-valuenow={have}>
      <div className="xp-row">
        <span className="xp-tag">EXP</span>
        <div className="xp-bar">
          <div className={`xp-fill ${bar >= 100 ? 'is-full' : ''}`} style={{ width: `${bar}%` }} />
          <span className="xp-num">{maxed ? 'MAX' : `${have} / ${hi - lo}`}</span>
        </div>
      </div>
      <span className="xp-next small">{maxed ? '가장 멋진 모습이에요!' : `다음은 ${STAGE_NAMES[level.stage + 1]}`}</span>
    </div>
  );
}
