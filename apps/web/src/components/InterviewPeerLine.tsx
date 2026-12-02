import { useEffect, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { interviewPeerLine, ROLE_FAMILIES, strengthFamily, strengthProfile, type InterviewPeerLine as Line, type InterviewSession } from '@cc/core';
import { peekStrength, usePeerConsent } from '../lib/peer.ts';
import { useJourney } from '../lib/journey.ts';
import '../interviewFinale.css';

/**
 * 이번 면접 답만으로 잰 숫자를 다른 지원자와 견준 한 줄 (상위 30% 안인 항목이 있을 때만).
 * 나누기를 켠 사람만, 저장하지 않고 순위만 본다. 답 평가가 모이기 전이거나 견줄 게 없으면 null.
 */
export function useInterviewPeerLine(session: InterviewSession, ready = true): Line | null {
  const j = useJourney();
  const consent = usePeerConsent();
  const family = strengthFamily(j.profile.desiredRoles ?? []);
  const familyLabel = ROLE_FAMILIES.find((f) => f.id === family)?.label ?? null;
  const values = useMemo(() => strengthProfile([session], []).values, [session]);
  const sig = JSON.stringify(values);
  const [line, setLine] = useState<Line | null>(null);
  useEffect(() => {
    if (!consent || !ready || session.single || !Object.keys(values).length) return;
    let live = true;
    void peekStrength(family, values).then((r) => live && setLine(interviewPeerLine(values, r, familyLabel)));
    return () => {
      live = false;
    };
  }, [consent, ready, sig, family]);
  return line;
}

export function InterviewPeerLineView({ line, className = '' }: { line: Line; className?: string }) {
  return (
    <div className={`iv-peer-line ${className}`}>
      <Users size={16} aria-hidden />
      <div>
        <strong>{line.text}</strong>
        <span className="small muted">{line.note}</span>
      </div>
    </div>
  );
}

/** 훅 없이 끼워 넣는 꼴 (보고서처럼 앞에서 일찍 돌아가는 화면에서) */
export function InterviewPeerLineFor({ session, ready = true, className = '' }: { session: InterviewSession; ready?: boolean; className?: string }) {
  const line = useInterviewPeerLine(session, ready);
  return line ? <InterviewPeerLineView line={line} className={className} /> : null;
}
