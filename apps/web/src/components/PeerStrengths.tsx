import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { pickStrengths, ROLE_FAMILIES, STRENGTH_COPY, strengthFamily, strengthProfile, strengthRankLine, type StrengthPick, type StrengthResult } from '@cc/core';
import { setPeerConsent, submitStrength, usePeerConsent } from '../lib/peer.ts';
import { useJourney } from '../lib/journey.ts';
import { toast } from '../lib/celebrate.ts';
import '../peer.css';

/**
 * 나 탭: 다른 지원자와 견준 내 강점.
 * 내 연습 기록과 경험 카드에서 뽑은 숫자를 나누기를 켠 사람들과 견줘, 강점 두 개와 보강할 점 하나를 내 기록과 함께 보여 준다.
 * 나누기를 켜지 않았으면 켜는 길만 보여 준다. 견줄 숫자가 아직 없으면 카드를 그리지 않는다.
 */
export function PeerStrengths() {
  const j = useJourney();
  const consent = usePeerConsent();
  const profile = useMemo(() => strengthProfile(j.sessions, j.cards), [j.sessions, j.cards]);
  const family = strengthFamily(j.profile.desiredRoles ?? []);
  const familyLabel = ROLE_FAMILIES.find((f) => f.id === family)?.label ?? null;
  const [result, setResult] = useState<StrengthResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasValues = Object.keys(profile.values).length > 0;
  const sig = JSON.stringify([family, profile.values]);

  useEffect(() => {
    if (!consent || !hasValues) return setResult(null);
    let live = true;
    setFailed(false);
    void submitStrength(family, profile.values)
      .then((r) => live && setResult(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [consent, sig]);

  if (!hasValues) return null;

  const turnOn = async () => {
    setBusy(true);
    try {
      await setPeerConsent(true);
      toast('다른 지원자와 나누기를 켰어요', '설정에서 언제든 끌 수 있어요');
    } finally {
      setBusy(false);
    }
  };

  if (!consent)
    return (
      <section className="card stack peer-strength">
        <div className="row">
          <Users size={20} aria-hidden />
          <h2>다른 지원자와 견준 내 강점</h2>
        </div>
        <p className="small muted">
          나누기를 켜면 연습 답변 채점 평균과 말버릇 횟수 같은 숫자만 이름 없이 나누고, 같은 직군 지원자보다 잘하는 점을 짚어 드려요. 답변 글과 녹음은 보내지 않아요.
        </p>
        <div className="row">
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void turnOn()}>
            나누고 내 강점 보기
          </button>
        </div>
      </section>
    );

  if (failed || !result) return null;
  const { strengths, weak } = pickStrengths(profile.values, result.ranks);
  const ranked = Object.keys(result.ranks).length;
  const item = (p: StrengthPick, kind: 'strong' | 'weak') => {
    const c = STRENGTH_COPY[p.key];
    return (
      <li key={p.key} className={`peer-strength-item peer-strength-item--${kind}`}>
        <div className="peer-strength-head">
          <strong>{c.label}</strong>
          {kind === 'strong' && <span className="chip static">{strengthRankLine(result.scope, familyLabel, p.rank)}</span>}
        </div>
        <p className="small">{kind === 'strong' ? c.mine(p.mine, profile.basis) : c.action}</p>
        <p className="small muted">{c.compare(p.mine, p.rank.avg)}</p>
        {kind === 'weak' && (
          <a className="btn btn--sm" href={c.href}>
            해 보기
          </a>
        )}
      </li>
    );
  };

  return (
    <section className="card stack peer-strength">
      <div className="row">
        <Users size={20} aria-hidden />
        <h2>다른 지원자와 견준 내 강점</h2>
      </div>
      {ranked === 0 ? (
        <p className="small muted">아직 견줄 사람이 모이는 중이에요. 나누기를 켠 지원자가 20명 넘게 모이면 내 강점을 짚어 드릴게요.</p>
      ) : (
        <>
          {strengths.length > 0 ? (
            <ul className="peer-strength-list">{strengths.map((p) => item(p, 'strong'))}</ul>
          ) : (
            <p className="small muted">아직 크게 앞서는 항목은 없어요. 대부분 다른 지원자와 비슷해요.</p>
          )}
          {weak && (
            <>
              <h3>하나만 보강하면 좋아요</h3>
              <ul className="peer-strength-list">{item(weak, 'weak')}</ul>
            </>
          )}
          <p className="small muted">
            {result.scope === 'family' && familyLabel ? `${familyLabel} 직군을 고른 지원자끼리 견줬어요.` : '나누기를 켠 지원자 전체와 견줬어요.'} 합격 여부가 아니라 답하는 습관과 준비해 둔
            경험만 견줘요.
          </p>
        </>
      )}
    </section>
  );
}
