import { useEffect, useState } from 'react';
import {
  overallChangeLine,
  overallLine,
  passedLines,
  passedNext,
  passedRankLine,
  reqEdgeLine,
  reqGapLine,
  OVERALL_NOTE,
  OVERALL_TITLE,
  PASSED_ACTION,
  PASSED_NOTE,
  PASSED_TITLE,
  PREP_SHOW_TOP_UNTIL,
  type OverallPart,
  type OverallRank,
  type PassedKey,
  type PassedPattern,
  type PrepCounts,
  type RankChange,
  type ReqPick,
} from '@cc/core';
import '../peer.css';

/**
 * 준비하기 카드 위쪽의 "같은 공고를 준비한 사람들과 견주기" 조각 (PrepStanding에서 쓴다).
 * - OverallPlace: 이 공고에서 내 자리와 지난번보다 움직인 만큼
 * - ReqEdges: 다른 사람이 적게 채운 요건을 나는 채운 것(차별점)과, 다른 사람이 많이 채웠는데 나만 빈 요건 하나
 * - PassedCompare: 붙었다고 알려 준 사람들의 평균과 내 준비한 양을 나란히
 * 숫자와 문구는 모두 core(peerPosting.ts)에서 오고, 여기서는 그리기와 버튼만 맡는다.
 */

/** 자리 줄에 찍는 다른 사람 점 수 상한 (사람 수가 많아도 줄이 빽빽하지 않게) */
const TRACK_DOTS = 24;

/** 처진 몫을 채우는 버튼 이름 (문장은 overallLine 안에 이미 있어요) */
const LAG_BUTTON: Record<OverallPart, string> = { doc: '요건 채우러 가기', prep: '모의면접 보러 가기', habit: '다시 답하러 가기' };

export function OverallPlace({ rank, change, onLag }: { rank: OverallRank; change: RankChange | null; onLag: (part: OverallPart) => void }) {
  const line = overallLine(rank);
  const changeLine = overallChangeLine(change);
  const shown = rank.top <= PREP_SHOW_TOP_UNTIL;
  // 앞쪽이 오른쪽. 상위 25%면 줄의 75% 자리
  const at = Math.max(4, Math.min(96, 100 - rank.top));
  const [placed, setPlaced] = useState(false);
  useEffect(() => {
    const t = window.requestAnimationFrame(() => setPlaced(true));
    return () => window.cancelAnimationFrame(t);
  }, []);
  if (!line) return null;
  const dots = Math.min(TRACK_DOTS, Math.max(0, rank.people - 1));
  return (
    <section className="pp-section pp-overall">
      <h3>{OVERALL_TITLE}</h3>
      <p className="pp-lead">{line}</p>
      {shown && (
        <div className="pp-track" role="img" aria-label={`이 공고를 준비한 ${rank.people}명 중 앞쪽 ${rank.top}%`}>
          <div className="pp-track-rail">
            {Array.from({ length: dots }, (_, i) => (
              <i key={i} className="pp-track-dot" style={{ left: `${((i + 0.5) / dots) * 100}%`, animationDelay: `${i * 20}ms` }} />
            ))}
            <span className="pp-track-me" style={{ left: placed ? `${at}%` : '0%' }}>
              <b>나</b>
            </span>
          </div>
          <div className="pp-track-ends small muted" aria-hidden>
            <span>뒤쪽</span>
            <span>앞쪽</span>
          </div>
        </div>
      )}
      {changeLine && <p className="small pp-change">{changeLine}</p>}
      {!shown && (
        <button className="btn btn--sm pp-action" onClick={() => onLag(rank.lag ?? 'prep')}>
          {LAG_BUTTON[rank.lag ?? 'prep']}
        </button>
      )}
      <p className="small muted">{OVERALL_NOTE}</p>
    </section>
  );
}

export function ReqEdges({
  edges,
  gap,
  letter,
  gapLabel,
  onGap,
}: {
  edges: ReqPick[];
  gap: ReqPick | null;
  /** 자소서로 가는 길 (이름과 주소) */
  letter: { label: string; href: string };
  gapLabel: string;
  onGap: () => void;
}) {
  if (!edges.length && !gap) return null;
  return (
    <section className="pp-section">
      <h3>{edges.length ? '내 서류의 차별점' : '먼저 채우면 좋은 요건'}</h3>
      {edges.length > 0 && (
        <>
          <ul className="pp-items">
            {edges.map((p) => (
              <li key={p.share.key} className="pp-item pp-item--edge">
                <p className="small">{reqEdgeLine(p)}</p>
              </li>
            ))}
          </ul>
          <p className="small muted">자소서 첫 문단에 이 경험을 먼저 꺼내 보면 눈에 잘 띄어요.</p>
          <a className="btn btn--sm pp-action" href={letter.href}>
            {letter.label}
          </a>
        </>
      )}
      {gap && (
        <div className="pp-item pp-item--gap">
          <p className="small">{reqGapLine(gap)}</p>
          <button className="btn btn--sm pp-action" onClick={onGap}>
            {gapLabel}
          </button>
        </div>
      )}
    </section>
  );
}

const BAR_LABEL: Record<Exclude<PassedKey, 'doc'>, { label: string; unit: string }> = {
  interviews: { label: '모의면접', unit: '번' },
  retries: { label: '다시 답하기', unit: '번' },
  quests: { label: '필수 과제', unit: '개' },
  docFit: { label: '서류 점수', unit: '점' },
};

const PASSED_BUTTON: Record<PassedKey, string> = {
  interviews: '모의면접 보러 가기',
  retries: '다시 답하러 가기',
  quests: '과제 하나 담기',
  docFit: '요건 채우러 가기',
  doc: '자소서 고치러 가기',
};

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function PassedCompare({ pattern, counts, myFit, onAction }: { pattern: PassedPattern; counts: PrepCounts; myFit: number | null; onAction: (key: PassedKey) => void }) {
  const [more, setMore] = useState(false);
  const lines = passedLines(pattern, counts, myFit);
  if (!lines.length) return null;
  const next = passedNext(pattern, counts, myFit);
  const who = `${pattern.scope === 'role' ? '이 공고' : '이 회사'}에 붙었다고 알려 준 ${pattern.people}명 평균`;
  const bars: { key: Exclude<PassedKey, 'doc'>; me: number | null; them: number }[] = [
    { key: 'interviews', me: counts.interviews, them: pattern.avg.interviews },
    { key: 'retries', me: counts.retries, them: pattern.avg.retries },
    { key: 'quests', me: counts.quests, them: pattern.avg.quests },
    ...(pattern.docFitAvg !== null ? [{ key: 'docFit' as const, me: myFit, them: pattern.docFitAvg }] : []),
  ];
  const nextLine = next ? lines.find((l) => l.key === next.key) : null;
  const rest = lines.filter((l) => l.key !== next?.key);
  const rankLine = passedRankLine(pattern.people, pattern.behindMe);
  return (
    <section className="pp-section">
      <h3>{PASSED_TITLE}</h3>
      <div className="pp-legend small muted" aria-hidden>
        <span>
          <i className="pp-swatch pp-swatch--me" />나
        </span>
        <span>
          <i className="pp-swatch pp-swatch--them" />
          {who}
        </span>
      </div>
      {rankLine && <p className="pp-lead">{rankLine}</p>}
      <ul className="pp-bars">
        {bars.map((b) => {
          const max = b.key === 'docFit' ? 100 : Math.max(1, b.them, b.me ?? 0);
          const { label, unit } = BAR_LABEL[b.key];
          const meText = b.me === null ? '아직' : `${fmt(b.me)}${unit}`;
          return (
            <li key={b.key} className={`pp-bar ${next?.key === b.key ? 'pp-bar--next' : ''}`} aria-label={`${label}: 나 ${meText}, ${who} ${fmt(b.them)}${unit}`}>
              <span className="pp-bar-label">{label}</span>
              <div className="pp-bar-pair" aria-hidden>
                <div className="pp-bar-track">
                  <div className="pp-bar-fill pp-bar-fill--me" style={{ width: `${((b.me ?? 0) / max) * 100}%` }} />
                  <span className="pp-bar-num">{meText}</span>
                </div>
                <div className="pp-bar-track">
                  <div className="pp-bar-fill pp-bar-fill--them" style={{ width: `${(b.them / max) * 100}%` }} />
                  <span className="pp-bar-num">{`${fmt(b.them)}${unit}`}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {next && nextLine ? (
        <div className="pp-item pp-item--gap">
          <p className="small">{nextLine.line}</p>
          <p className="small">{PASSED_ACTION[next.key]}</p>
          <button className="btn btn--sm pp-action" onClick={() => onAction(next.key)}>
            {PASSED_BUTTON[next.key]}
          </button>
        </div>
      ) : (
        <p className="small">붙었다고 알려 준 사람들의 평균만큼 준비했어요.</p>
      )}
      {rest.length > 0 && (
        <>
          <button className="btn btn--ghost btn--sm pp-more" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? '접기' : '더 보기'}
          </button>
          {more && (
            <ul className="list small pp-more-lines">
              {rest.map((l) => (
                <li key={l.key}>{l.line}</li>
              ))}
            </ul>
          )}
        </>
      )}
      <p className="small muted">{PASSED_NOTE}</p>
    </section>
  );
}
