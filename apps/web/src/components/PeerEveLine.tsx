import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { docFitScore, peerEveLines, peerReqRows, PEER_EVE_TITLE, type PeerEveWhen, prepCounts, ROLE_FAMILIES, strengthFamily, strengthProfile, type Goal, type PeerEveLine as Line, type PeerReqShare, type StrengthResult } from '@cc/core';
import { submitPrep, submitStrength, usePeerConsent } from '../lib/peer.ts';
import { useJourney } from '../lib/journey.ts';
import '../peerEve.css';

/** 같은 입력이면 이번 실행 동안 다시 묻지 않는다 (전날 연습 처음과 끝, 면접 보기 화면이 같은 값을 쓴다) */
const cache = new Map<string, Promise<unknown>>();
function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = run().catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, p);
  }
  return p;
}

/**
 * 면접 전날 한 줄: 다른 지원자와 견줘 내일 꺼낼 습관 하나 (그리고 이 공고에서 나만 채운 요건 하나).
 * 나누기를 켜고 순위를 받았을 때만 보여 준다. 꺼져 있거나 순위가 없으면 아무것도 그리지 않는다 (여기서는 켜자고 하지 않는다).
 */
export function PeerEveLine({ goal, className = '', when = 'tomorrow' }: { goal: Goal; className?: string; when?: PeerEveWhen }) {
  const j = useJourney();
  const consent = usePeerConsent();
  const profile = useMemo(() => strengthProfile(j.sessions, j.cards), [j.sessions, j.cards]);
  const family = strengthFamily(j.profile.desiredRoles ?? []);
  const familyLabel = ROLE_FAMILIES.find((f) => f.id === family)?.label ?? null;
  const fit = useMemo(() => docFitScore(goal, j.profile.experiences), [goal, j.profile.experiences]);
  const counts = useMemo(() => prepCounts(goal, j.sessions, j.quests), [goal, j.sessions, j.quests]);
  const [strength, setStrength] = useState<StrengthResult | null>(null);
  const [shares, setShares] = useState<PeerReqShare[]>([]);
  const hasValues = Object.keys(profile.values).length > 0;
  const sSig = JSON.stringify(['s', family, profile.values]);
  const pSig = JSON.stringify(['p', goal.id, counts, fit?.basis ?? null, fit?.score ?? null]);

  useEffect(() => {
    if (!consent || !hasValues) return setStrength(null);
    let live = true;
    void once(sSig, () => submitStrength(family, profile.values))
      .then((r) => live && setStrength(r))
      .catch(() => live && setStrength(null));
    return () => {
      live = false;
    };
  }, [consent, sSig]);

  useEffect(() => {
    if (!consent || !fit) return setShares([]);
    let live = true;
    void once(pSig, () => submitPrep(goal, counts, fit))
      .then((r) => live && setShares(r?.reqs ?? []))
      .catch(() => live && setShares([]));
    return () => {
      live = false;
    };
  }, [consent, pSig]);

  if (!consent) return null;
  const lines: Line[] = peerEveLines({ values: profile.values, basis: profile.basis, strength, familyLabel, when, reqs: fit ? { mine: peerReqRows(fit), shares } : null });
  if (!lines.length) return null;
  return (
    <section className={`card peer-eve ${className}`.trim()} aria-label={PEER_EVE_TITLE[when]}>
      <span className="peer-eve-eyebrow">
        <Sparkles size={14} aria-hidden /> {PEER_EVE_TITLE[when]}
      </span>
      {lines.map((l) => (
        <div key={l.kind} className={`peer-eve-line peer-eve-line--${l.kind}`}>
          <p className="peer-eve-text">{l.text}</p>
          <p className="small muted">{l.detail}</p>
        </div>
      ))}
    </section>
  );
}
