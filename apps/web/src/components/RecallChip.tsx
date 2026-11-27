import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Quote } from 'lucide-react';
import { detachDrills, localDay, pickRecall, type Recall, type RecallContext } from '@cc/core';
import { useGoals, useProfile, useSessions } from '../lib/store.ts';
import { clearRecallSeen, markRecallSeen, readRecallSeen } from '../lib/recallSeen.ts';
import '../recallChip.css';

/**
 * 내 기록 인용 칩. 화면마다 같은 모양으로, 내가 예전에 한 말이나 적은 글을 날짜와 함께 그대로 보여 주고, 누르면 그 기록으로 간다.
 * 무엇을 고를지는 @cc/core의 pickRecall이 정한다. 고를 게 없으면 아무것도 그리지 않는다.
 * - ctx를 주면 기록 저장소에서 골라 오고, recall을 주면 그대로 그린다 (찌를 곳 재료처럼 화면이 이미 고른 것)
 */
export function RecallChip({ ctx, recall, screen, className = '' }: { ctx?: RecallContext; recall?: Recall | null; screen: string; className?: string }) {
  const [stored] = useSessions();
  const [profile] = useProfile();
  const [goals] = useGoals();
  const sessions = useMemo(() => detachDrills(stored), [stored]);
  const r = recall !== undefined ? recall : ctx ? pickRecall(ctx, { sessions, cards: profile.experiences, goals }) : null;
  const key = r ? `${r.href}|${r.quote}` : '';
  useEffect(() => {
    if (key) markRecallSeen(screen);
  }, [key, screen]);
  if (!r) return null;
  return (
    <a className={`recall ${className}`} href={r.href} aria-label={`${r.source} 보기`}>
      <Quote className="recall-mark" size={16} strokeWidth={2.6} aria-hidden />
      <span className="recall-body">
        <RecallLine r={r} />
        <span className="recall-src">{r.source}</span>
      </span>
      <ChevronRight className="recall-go" size={16} aria-hidden />
    </a>
  );
}

/** 날짜 말: 오늘, 어제, 2주 넘으면 "3주 전", 그 밖에는 "10월 31일" */
export function recallWhen(iso: string, now = new Date()): string {
  if (!iso) return '';
  const days = Math.round((Date.parse(`${localDay(now)}T00:00:00Z`) - Date.parse(`${localDay(iso)}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return '오늘';
  if (days === 1) return '어제';
  if (days >= 14) return `${Math.floor(days / 7)}주 전`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** 날짜 뒤 조사. "오늘", "어제"는 그대로, 날짜는 "에" (잰 것은 "는"을 더해 견주는 말로) */
function at(when: string, topic: boolean): string {
  if (!when) return '';
  if (when === '오늘' || when === '어제') return topic ? `${when}${when === '오늘' ? '은' : '는'}` : when;
  return `${when}에${topic ? '는' : ''}`;
}

function RecallLine({ r }: { r: Recall }) {
  const when = recallWhen(r.when);
  const quote = r.verbatim ? <q className="recall-q">{r.quote}</q> : <strong className="recall-n">{r.quote}</strong>;
  if (r.kind === 'score')
    return (
      <span className="recall-line">
        {at(when, true)} <strong className="recall-n">{r.figure}</strong>이었어요. 그때 {quote}
        {r.verb}
      </span>
    );
  return (
    <span className="recall-line">
      {at(when, r.kind === 'measure')} {quote}
      {r.verb}
    </span>
  );
}

/** 나 › 설정 아래 개발 모드에서만: 칩이 화면마다 며칠 동안 몇 번 보였는지 */
export function RecallSeenStats() {
  const [seen, setSeen] = useState(readRecallSeen);
  const days = Object.keys(seen).sort().reverse();
  return (
    <section className="card stack recall-stats">
      <h2>내 기록 인용 칩 (개발 모드)</h2>
      <p className="small muted">이 기기에서 칩이 보인 횟수예요. 일반 화면에는 보이지 않아요.</p>
      {days.length === 0 ? (
        <p className="small">아직 보인 적이 없어요.</p>
      ) : (
        <table className="recall-stats-table small">
          <tbody>
            {days.map((d) => (
              <tr key={d}>
                <th scope="row">{d}</th>
                <td>
                  {Object.entries(seen[d])
                    .map(([screen, n]) => `${screen} ${n}`)
                    .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button
        className="btn btn--ghost btn--sm"
        onClick={() => {
          clearRecallSeen();
          setSeen({});
        }}
      >
        횟수 지우기
      </button>
    </section>
  );
}
