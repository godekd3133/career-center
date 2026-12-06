import { ArrowRight, Check, MessagesSquare } from 'lucide-react';
import type { Experience } from '@cc/core';
import '../cards.css';

/** 경험 카드를 그림으로: 이야기 순서, 한 일의 순서, 전과 후 숫자, 채운 칸. 대화로 경험 찾기와 경험 카드 목록이 함께 쓴다 */

/** 값에서 첫 숫자와 그 뒤 단위. "하루 20개" → 20, "개" */
export function numOf(v: string): { n: number; unit: string } | null {
  const m = /(-?\d[\d,]*(?:\.\d+)?)\s*([^\d\s]*)/.exec(v);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ''));
  return Number.isFinite(n) ? { n, unit: m[2] ?? '' } : null;
}

/** 전과 후. 단위가 같은 숫자면 막대 길이로, 아니면 두 값만 나란히 */
export function CompareBars({ c }: { c: { label: string; before: string; after: string } }) {
  const a = numOf(c.before);
  const b = numOf(c.after);
  const bars = a && b && a.unit === b.unit && Math.max(a.n, b.n) > 0;
  const max = bars ? Math.max(a!.n, b!.n) : 1;
  return (
    <div className={`disc-compare ${bars ? 'bars' : ''}`}>
      {c.label && <span className="small muted">{c.label}</span>}
      {(
        [
          ['전', c.before, a],
          ['후', c.after, b],
        ] as const
      ).map(([k, v, x]) => (
        <div key={k} className={`disc-compare-row ${k === '후' ? 'after' : ''}`}>
          <span className="small muted disc-compare-k">{k}</span>
          {bars ? (
            <span className="disc-compare-track">
              <span className="disc-compare-bar" style={{ width: `${Math.max(6, (x!.n / max) * 100)}%` }} />
            </span>
          ) : null}
          <strong className="disc-compare-v">{v}</strong>
        </div>
      ))}
    </div>
  );
}

/** 전과 후가 같은 단위의 숫자면 얼마나 달라졌는지 (예: "75% 줄었어요", "3배가 됐어요") */
export function changeOf(before: string, after: string): string {
  const a = numOf(before);
  const b = numOf(after);
  if (!a || !b || a.unit !== b.unit || a.n <= 0 || a.n === b.n) return '';
  if (b.n >= a.n * 2) return `${Math.round((b.n / a.n) * 10) / 10}배가 됐어요`;
  const pct = Math.round((Math.abs(b.n - a.n) / a.n) * 100);
  return pct ? `${pct}% ${b.n < a.n ? '줄었어요' : '늘었어요'}` : '';
}

/** 한 일을 문장으로 나눈 순서. 두 문장 이상일 때만 */
export function stepsOf(action: string): string[] {
  const parts = action
    .split(/(?<=[.!?。]|요\.|다\.)\s+|\n+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 4);
  return parts.length >= 2 && parts.length <= 6 ? parts : [];
}

/** 카드 칸 여섯 개 중 채운 것 */
const FILL_KEYS = [
  ['상황', (c: Experience) => c.situation],
  ['기준', (c: Experience) => c.criteria],
  ['한 일', (c: Experience) => c.action],
  ['협업', (c: Experience) => c.collab],
  ['결과', (c: Experience) => c.result],
  ['숫자', (c: Experience) => (c.metric?.after ? `${c.metric.before} ${c.metric.after}` : '')],
] as const;

export function fillOf(c: Experience): { k: string; on: boolean }[] {
  return FILL_KEYS.map(([k, f]) => ({ k, on: !!f(c)?.trim() }));
}

/** 만든 카드를 이야기 순서대로: 상황 → (기준) → 한 일 → (협업) → 결과. 한 일이 여러 문장이면 순서 그림으로, 숫자가 있으면 전후 막대 */
export function CardStory({ c }: { c: Experience }) {
  const steps = stepsOf(c.action ?? '');
  const rows = (
    [
      ['상황', c.situation],
      ['기준', c.criteria],
      ['한 일', c.action],
      ['협업', c.collab],
      ['결과', c.result],
    ] as const
  ).filter(([, v]) => v?.trim());
  const change = c.metric?.before && c.metric.after ? changeOf(c.metric.before, c.metric.after) : '';
  return (
    <div className="card-pic">
      <ol className="disc-story">
        {rows.map(([k, v], i) => (
          <li key={k} className={k === '결과' ? 'result' : ''} style={{ animationDelay: `${120 + i * 80}ms` }}>
            <span className="disc-story-k">{k}</span>
            {k === '한 일' && steps.length ? (
              <ol className="disc-flow card-pic-steps">
                {steps.map((s, n) => (
                  <li key={`${n}-${s}`} style={{ animationDelay: `${200 + n * 90}ms` }}>
                    <span className="disc-flow-n">{n + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <span className="disc-story-v">{v}</span>
            )}
          </li>
        ))}
      </ol>
      {c.metric?.after && (
        <div className="card-pic-metric">
          {c.metric.before ? (
            <CompareBars c={c.metric} />
          ) : (
            <div className="card-pic-big">
              {c.metric.label && <span className="small muted">{c.metric.label}</span>}
              <strong>{c.metric.after}</strong>
            </div>
          )}
          {change && <span className="card-pic-change">{change}</span>}
        </div>
      )}
    </div>
  );
}

/** 여섯 칸 중 채운 칸. 빈 칸이 있으면 대화로 채우러 간다 */
export function CardFill({ c, href = '#/me/discover' }: { c: Experience; href?: string }) {
  const f = fillOf(c);
  const done = f.filter((x) => x.on).length;
  return (
    <div className="card-fill">
      <ul className="card-fill-cells" aria-label={`여섯 칸 중 ${done}칸 채웠어요`}>
        {f.map((x) => (
          <li key={x.k} className={x.on ? 'on' : ''}>
            {x.on && <Check size={11} strokeWidth={3} aria-hidden />}
            {x.k}
          </li>
        ))}
      </ul>
      {done < f.length && (
        <a className="link-btn small card-fill-go" href={href}>
          <MessagesSquare size={14} aria-hidden /> 빈 칸 대화로 채우기
        </a>
      )}
    </div>
  );
}

/** 접힌 카드에 한 줄로: 숫자가 있으면 전 → 후, 채운 칸 점 */
export function CardGlance({ c }: { c: Experience }) {
  const f = fillOf(c);
  const done = f.filter((x) => x.on).length;
  const m = c.metric;
  const change = m?.before && m.after ? changeOf(m.before, m.after) : '';
  return (
    <div className="card-glance">
      {m?.after && (
        <span className="card-glance-num">
          {m.label && <span className="muted">{m.label}</span>}
          {m.before && (
            <>
              <span>{m.before}</span>
              <ArrowRight size={13} aria-hidden />
            </>
          )}
          <strong>{m.after}</strong>
          {change && <em>{change}</em>}
        </span>
      )}
      <span className="card-glance-fill" aria-label={`여섯 칸 중 ${done}칸`}>
        {f.map((x) => (
          <i key={x.k} className={x.on ? 'on' : ''} title={x.k} />
        ))}
      </span>
    </div>
  );
}
