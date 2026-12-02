import type { ReactNode } from 'react';
import { ArrowUpRight, Swords } from 'lucide-react';
import {
  nextTierLine,
  PACE_CURVE_DAYS,
  paceCurveLine,
  rivalHeadline,
  rivalItems,
  rivalPrepLine,
  STRENGTH_COPY,
  strengthValueText,
  versusLine,
  type NextTierPick,
  type PaceCurve,
  type RivalGroup,
  type StrengthKey,
  type StrengthValues,
  type VersusRow,
} from '@cc/core';
import '../peerVersus.css';

/**
 * 앞에 있는 사람과 나를 대놓고 견주는 조각들 (계산은 core/peerVersus.ts).
 * - NextTierCard: 가장 적게 올려도 한 칸 올라가는 항목 하나
 * - VersusTop: 항목마다 나, 평균, 상위 10%를 나란히
 * - RivalRace: 나와 자리가 비슷한 지원자 몇 명의 평균과 항목마다 누가 앞서는지
 * - PaceCurveChart: 면접까지 남은 날이 비슷한 사람들의 모의면접 수 곡선 위에 나
 */

const LOWER_BETTER = new Set<StrengthKey>(['fillers', 'startFast']);
/** 막대 길이: 셋 중 가장 좋은 값을 끝으로 두고 좋은 만큼 길게 (낮을수록 좋은 항목은 뒤집는다) */
function goodness(key: StrengthKey, v: number, best: number): number {
  if (LOWER_BETTER.has(key)) return v <= 0 ? 1 : Math.max(0.06, Math.min(1, best / v));
  return best <= 0 ? 0.06 : Math.max(0.06, Math.min(1, v / best));
}
const bestOf = (key: StrengthKey, xs: number[]) => (LOWER_BETTER.has(key) ? Math.min(...xs) : Math.max(...xs));

export function NextTierCard({ pick }: { pick: NextTierPick }) {
  const c = STRENGTH_COPY[pick.key];
  return (
    <div className="vs-next">
      <p className="vs-next-tiers" aria-hidden>
        <span>상위 {pick.from}%</span>
        <ArrowUpRight size={18} />
        <b>상위 {pick.to}%</b>
      </p>
      <p className="vs-next-line">{nextTierLine(pick)}</p>
      <p className="small muted">{c.action}</p>
      <a className="btn btn--primary btn--sm" href={c.href}>
        지금 올리러 가기
      </a>
    </div>
  );
}

export function VersusTop({ rows }: { rows: VersusRow[] }) {
  if (!rows.length) return null;
  const shown = rows.slice(0, 4);
  return (
    <section className="vs-section">
      <h3>상위 10%와 나란히 놓고 보기</h3>
      <div className="pp-legend small muted" aria-hidden>
        <span>
          <i className="pp-swatch pp-swatch--me" />나
        </span>
        <span>
          <i className="pp-swatch vs-swatch--avg" />
          평균
        </span>
        <span>
          <i className="pp-swatch vs-swatch--top" />
          상위 10%
        </span>
      </div>
      <ul className="vs-rows">
        {shown.map((r) => {
          const best = bestOf(r.key, [r.mine, r.avg, r.top10]);
          const bar = (cls: string, v: number) => (
            <div className="pp-bar-track">
              <div className={`pp-bar-fill ${cls}`} style={{ width: `${goodness(r.key, v, best) * 100}%` }} />
              <span className="pp-bar-num">{strengthValueText(r.key, v)}</span>
            </div>
          );
          return (
            <li key={r.key} className={`vs-row${r.gap === 0 ? ' vs-row--ahead' : ''}`}>
              <div className="vs-row-head">
                <strong>{STRENGTH_COPY[r.key].label}</strong>
                <span className="chip static">상위 {r.tier}%</span>
              </div>
              <div className="pp-bar-pair" aria-hidden>
                {bar('pp-bar-fill--me', r.mine)}
                {bar('vs-fill--avg', r.avg)}
                {bar('vs-fill--top', r.top10)}
              </div>
              <p className="small">{versusLine(r)}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function RivalRace({ values, rival }: { values: StrengthValues; rival: RivalGroup }) {
  const items = rivalItems(values, rival);
  if (items.length < 2) return null;
  const prep = rivalPrepLine(rival);
  const ahead = items.filter((i) => i.ahead).length;
  const behind = items.filter((i) => !i.ahead && !i.same).length;
  return (
    <section className="vs-section vs-rival">
      <div className="row">
        <Swords size={18} aria-hidden />
        <h3>나와 자리가 비슷한 {rival.people}명과 겨루기</h3>
      </div>
      <div className="vs-score" aria-label={`${items.length}개 중 ${ahead}개 앞섬, ${behind}개 뒤처짐`}>
        <p>
          <b>{ahead}</b>
          <small>앞서요</small>
        </p>
        <span aria-hidden>:</span>
        <p className="vs-score-them">
          <b>{behind}</b>
          <small>뒤처져요</small>
        </p>
      </div>
      <p className="small">{rivalHeadline(items, rival)}</p>
      <ul className="vs-rival-list">
        {items.map((i) => (
          <li key={i.key} className={i.ahead ? 'is-ahead' : i.same ? 'is-same' : 'is-behind'}>
            <span className="vs-rival-label">{STRENGTH_COPY[i.key].label}</span>
            <span className="vs-rival-me">{strengthValueText(i.key, i.mine)}</span>
            <span className="vs-rival-vs" aria-hidden>
              {i.ahead ? '앞' : i.same ? '=' : '뒤'}
            </span>
            <span className="vs-rival-them">{strengthValueText(i.key, i.theirs)}</span>
          </li>
        ))}
      </ul>
      <p className="small muted">왼쪽이 나, 오른쪽이 그 {rival.people}명의 평균이에요. 한 사람의 값은 보여 주지 않아요.</p>
      {prep && (
        <div className={`prep-pace${prep.behind ? ' prep-pace--nudge' : ''}`}>
          <p>{prep.text}</p>
          {prep.behind && (
            <a className="btn btn--primary btn--sm" href="#/practice">
              따라잡으러 가기
            </a>
          )}
        </div>
      )}
    </section>
  );
}

/** 남은 날 칸을 고르게 놓은 x 자리 (0~1). 칸 사이 날은 그 사이에 둔다 */
function dayX(days: number): number {
  const ticks = [...PACE_CURVE_DAYS].reverse(); // 30, 14, 7, 3, 1
  const step = 1 / ticks.length;
  if (days >= ticks[0]) return 0;
  if (days <= 0) return 1;
  for (let i = 0; i < ticks.length - 1; i++) {
    const a = ticks[i];
    const b = ticks[i + 1];
    if (days <= a && days >= b) return (i + (a - days) / (a - b)) * step;
  }
  return (ticks.length - 1 + (1 - days)) * step;
}

export function PaceCurveChart({ curve, onMock, children }: { curve: PaceCurve; onMock: () => void; children?: ReactNode }) {
  const line = paceCurveLine(curve);
  const W = 320;
  const H = 150;
  const pad = { l: 28, r: 14, t: 16, b: 26 };
  const max = Math.max(1, curve.mine.interviews, ...curve.points.map((p) => p.avgInterviews)) * 1.15;
  const x = (d: number) => pad.l + dayX(d) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const pts = curve.points.map((p) => `${x(p.days).toFixed(1)},${y(p.avgInterviews).toFixed(1)}`).join(' ');
  return (
    <section className="vs-section">
      <h3>면접까지 남은 날로 본 준비량</h3>
      <svg className="vs-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={line?.text ?? '남은 날마다 다른 지원자의 모의면접 수 평균'}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} className="vs-curve-axis" />
        {[...PACE_CURVE_DAYS].map((d) => (
          <text key={d} x={x(d)} y={H - 8} className="vs-curve-tick" textAnchor="middle">
            D-{d}
          </text>
        ))}
        <polyline points={pts} className="vs-curve-line" fill="none" />
        {curve.points.map((p) => (
          <g key={p.days}>
            <circle cx={x(p.days)} cy={y(p.avgInterviews)} r={3.5} className="vs-curve-dot" />
            <text x={x(p.days)} y={y(p.avgInterviews) - 8} className="vs-curve-val" textAnchor="middle">
              {Number.isInteger(p.avgInterviews) ? p.avgInterviews : p.avgInterviews.toFixed(1)}
            </text>
          </g>
        ))}
        <circle cx={x(curve.mine.days)} cy={y(curve.mine.interviews)} r={7} className="vs-curve-me" />
        <text x={x(curve.mine.days)} y={y(curve.mine.interviews) + 20} className="vs-curve-me-label" textAnchor="middle">
          나
        </text>
      </svg>
      <p className="small muted">회색 선은 면접까지 남은 날이 그만큼인 다른 지원자들의 모의면접 수 평균이에요.</p>
      {children ??
        (line && (
          <div className={`prep-pace${line.behind ? ' prep-pace--nudge' : ''}`}>
            <p>{line.text}</p>
            {line.behind && (
              <button className="btn btn--primary btn--sm" onClick={onMock}>
                모의면접 보기
              </button>
            )}
          </div>
        ))}
    </section>
  );
}
