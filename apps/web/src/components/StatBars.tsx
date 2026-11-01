import { STAT_LABEL, type GrowthStats } from '@cc/core';
import { CountUp } from './CountUp.tsx';

const HINT: Record<keyof GrowthStats, string> = {
  speaking: '모의면접 전달력',
  fit: '회사 인재상과 맞는 답변',
  experience: '정리된 경험 카드',
  execution: '끝낸 준비 과제',
};

export function StatBars({ stats, delta }: { stats: GrowthStats; delta?: Partial<Record<keyof GrowthStats, number>> }) {
  return (
    <div className="stats">
      {(Object.keys(STAT_LABEL) as (keyof GrowthStats)[]).map((k) => (
        <div key={k} className="stat" title={HINT[k]}>
          <div className="stat-head">
            <span>{STAT_LABEL[k]}</span>
            <strong>
              <CountUp value={stats[k]} />
              {delta?.[k] ? <em className={delta[k]! > 0 ? 'up' : 'down'}>{delta[k]! > 0 ? `+${delta[k]}` : delta[k]}</em> : null}
            </strong>
          </div>
          <div className="bar">
            <div className={`bar-fill stat-${k}`} style={{ width: `${stats[k]}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
