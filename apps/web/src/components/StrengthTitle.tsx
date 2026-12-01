import { useEffect, useState } from 'react';
import { bestStrengthTitle, STRENGTH_KEYS, strengthTitleNote, type StrengthKey, type StrengthTitle } from '@cc/core';
import { rankHistory, usePeerConsent } from '../lib/peer.ts';
import '../peerStrengths.css';

/** 이보다 오래된 순위로는 칭호를 달지 않는다 (날) */
const TITLE_FRESH_DAYS = 30;
// lib/peer.ts가 나누기 상태를 고칠 때마다 보내는 이벤트 (순위 기록이 새로 쌓이면 칭호도 다시 본다)
const PEER_EVENT = 'cc:peer';

/** 이 기기에 남긴 강점 순위 중 최근 것으로 고른 가장 앞선 칭호 */
function titleFromHistory(): StrengthTitle | null {
  const since = Date.now() - TITLE_FRESH_DAYS * 86400000;
  const ranks: Partial<Record<StrengthKey, { top: number }>> = {};
  for (const k of STRENGTH_KEYS) {
    const last = rankHistory(k).at(-1);
    if (last && Date.parse(last.day) >= since) ranks[k] = { top: last.top };
  }
  return bestStrengthTitle(ranks);
}

/** 나 탭 햄스터 옆에 달 칭호. 나누기를 껐거나 상위 10% 안에 든 항목이 없으면 null */
export function useBestStrengthTitle(): StrengthTitle | null {
  const consent = usePeerConsent();
  const [title, setTitle] = useState(() => (consent ? titleFromHistory() : null));
  useEffect(() => {
    if (!consent) return setTitle(null);
    const on = () => setTitle(titleFromHistory());
    on();
    window.addEventListener(PEER_EVENT, on);
    return () => window.removeEventListener(PEER_EVENT, on);
  }, [consent]);
  return title;
}

/** 햄스터 칭호 배지. 바뀔 때마다 살짝 튀어나온다 */
export function StrengthTitleBadge({ title, size = 'md' }: { title: StrengthTitle; size?: 'sm' | 'md' }) {
  return (
    <span key={title.key} className={`strength-title strength-title--${size}`} title={strengthTitleNote(title)}>
      <span className="strength-title-top">상위 {title.top}%</span>
      {title.title}
    </span>
  );
}

/** 나 탭 머리의 햄스터 아래에 다는 칭호 */
export function MeHeadTitle() {
  const title = useBestStrengthTitle();
  if (!title) return null;
  return (
    <div className="me-title">
      <StrengthTitleBadge title={title} size="sm" />
    </div>
  );
}
