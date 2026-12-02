import { useEffect, useMemo, useState } from 'react';
import { TrendingUp, Users } from 'lucide-react';
import { InfoSheet } from './unfold/InfoSheet.tsx';
import {
  pickStrengths,
  risenStrengths,
  ROLE_FAMILIES,
  STRENGTH_COPY,
  strengthChangeLine,
  strengthFamily,
  strengthProfile,
  strengthRankLine,
  strengthTitleNote,
  strengthTitles,
  standingHeadline,
  standingHeadlineNote,
  nextTierPick,
  versusRows,
  type RankChange,
  type StandingHeadline,
  type StrengthKey,
  type StrengthPick,
  type StrengthResult,
} from '@cc/core';
import { rankChangeOf, setPeerConsent, STANDING_KEY, strengthRankChanges, submitStrength, usePeerConsent } from '../lib/peer.ts';
import { useJourney } from '../lib/journey.ts';
import { toast } from '../lib/celebrate.ts';
import { Character, DEFAULT_AVATAR } from './Character.tsx';
import { CountUp } from './CountUp.tsx';
import { StrengthShareButton } from './StrengthShareCard.tsx';
import { StrengthTitleBadge } from './StrengthTitle.tsx';
import { NextTierCard, RivalRace, VersusTop } from './PeerVersus.tsx';
import '../peer.css';
import '../peerStrengths.css';

/**
 * 나 탭: 다른 지원자와 견준 내 강점.
 * 내 연습 기록과 경험 카드에서 뽑은 숫자를 나누기를 켠 사람들과 견줘, 강점 두 개와 보강할 점 하나를 내 기록과 함께 보여 준다.
 * 나누기를 켜지 않았으면 켜는 길만 보여 준다. 견줄 숫자가 아직 없으면 카드를 그리지 않는다.
 * 상위 10% 안에 든 항목은 햄스터 칭호로, 일주일 넘게 지난 기록보다 앞으로 온 항목은 올라온 줄로 보여 준다.
 * 뒤로 간 항목은 말하지 않는다. 맨 아래에서 햄스터와 칭호, 강점 두 개를 그린 카드를 저장하거나 보낼 수 있다.
 */
export function PeerStrengths() {
  const j = useJourney();
  const consent = usePeerConsent();
  const profile = useMemo(() => strengthProfile(j.sessions, j.cards), [j.sessions, j.cards]);
  const family = strengthFamily(j.profile.desiredRoles ?? []);
  const familyLabel = ROLE_FAMILIES.find((f) => f.id === family)?.label ?? null;
  const [result, setResult] = useState<StrengthResult | null>(null);
  const [changes, setChanges] = useState<Partial<Record<StrengthKey, RankChange>>>({});
  const [standingChange, setStandingChange] = useState<RankChange | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [how, setHow] = useState(false);
  const hasValues = Object.keys(profile.values).length > 0;
  const sig = JSON.stringify([family, profile.values]);

  useEffect(() => {
    if (!consent || !hasValues) return setResult(null);
    let live = true;
    setFailed(false);
    void submitStrength(family, profile.values)
      .then((r) => {
        if (!live) return;
        setResult(r);
        // 오늘 순위가 기록된 뒤에 지난 기록과 견준다
        setChanges(strengthRankChanges());
        setStandingChange(rankChangeOf(STANDING_KEY));
      })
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
        <p className="small muted">같은 직군 지원자보다 내가 잘하는 점을 짚어 드려요.</p>
        <div className="row">
          <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void turnOn()}>
            나누고 내 강점 보기
          </button>
          {/* 무엇을 나누는지는 긴 설명이라 아래에서 올라오는 창으로 */}
          <button type="button" className="link-btn small" onClick={() => setHow(true)}>
            무엇을 나누나요?
          </button>
        </div>
        {how && (
          <InfoSheet title="무엇을 나누나요?" onClose={() => setHow(false)}>
            <p>연습 답변 채점 평균과 말버릇 횟수 같은 숫자만 이름 없이 나눠요.</p>
            <p>같은 직군 지원자와 견줘서 내가 잘하는 점과 자리를 짚어 드려요.</p>
            <p className="muted small">답변 글과 녹음은 보내지 않아요. 설정에서 언제든 끌 수 있어요.</p>
          </InfoSheet>
        )}
      </section>
    );

  if (failed || !result) return null;
  const { strengths, weak } = pickStrengths(profile.values, result.ranks);
  const ranked = Object.keys(result.ranks).length;
  // 내 값이 있는 항목의 순위만 칭호로 본다
  const titles = strengthTitles(Object.fromEntries(Object.entries(result.ranks).filter(([k]) => profile.values[k as StrengthKey] !== undefined)));
  const risen = risenStrengths(changes);
  const risenLine = (key: StrengthKey) => {
    const r = risen.find((x) => x.key === key);
    return r ? strengthChangeLine(key, r.change) : null;
  };
  const shown = new Set<StrengthKey>([...strengths.map((p) => p.key), ...(weak ? [weak.key] : [])]);
  const otherRisen = risen.filter((r) => !shown.has(r.key)).slice(0, 2);
  const who = (p: StrengthPick) => strengthRankLine(result.scope, familyLabel, p.rank);
  const headline = standingHeadline(result, profile.values, familyLabel, risen);
  const nextPick = nextTierPick(profile.values, result.ranks);
  const vsRows = versusRows(profile.values, result.ranks);
  const scopeNote = result.scope === 'family' && familyLabel ? `${familyLabel} 직군을 고른 지원자끼리 익명 숫자로 견줬어요` : '나누기를 켠 지원자끼리 익명 숫자로 견줬어요';

  const item = (p: StrengthPick, kind: 'strong' | 'weak') => {
    const c = STRENGTH_COPY[p.key];
    const up = risenLine(p.key);
    return (
      <li key={p.key} className={`peer-strength-item peer-strength-item--${kind}`}>
        <div className="peer-strength-head">
          <strong>{c.label}</strong>
          {kind === 'strong' && <span className="chip static">{who(p)}</span>}
        </div>
        <p className="small">{kind === 'strong' ? c.mine(p.mine, profile.basis) : c.action}</p>
        <p className="small muted">{c.compare(p.mine, p.rank.avg)}</p>
        {up && (
          <p className="small strength-up">
            <TrendingUp size={14} aria-hidden />
            {up}
          </p>
        )}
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
          {headline && <StandingHero headline={headline} change={headline.kind === 'overall' ? standingChange : null} look={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} />}
          {titles.length > 0 && (
            <div className="strength-titles">
              {titles.slice(0, 3).map((t) => (
                <StrengthTitleBadge key={t.key} title={t} />
              ))}
              <p className="small muted">{strengthTitleNote(titles[0])}</p>
            </div>
          )}
          {nextPick && <NextTierCard pick={nextPick} />}
          <VersusTop rows={vsRows} />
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
          {otherRisen.length > 0 && (
            <div className="strength-risen">
              <h3>올라온 것</h3>
              <ul>
                {otherRisen.map((r) => (
                  <li key={r.key} className="small strength-up">
                    <TrendingUp size={14} aria-hidden />
                    {strengthChangeLine(r.key, r.change)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.rival && <RivalRace values={profile.values} rival={result.rival} />}
          <p className="small muted">
            {result.scope === 'family' && familyLabel ? `${familyLabel} 직군을 고른 지원자끼리 견줬어요.` : '나누기를 켠 지원자 전체와 견줬어요.'} 합격 여부가 아니라 답하는 습관과 준비해 둔
            경험만 견줘요.
          </p>
          <StrengthShareButton
            input={{
              look: j.avatar?.look ?? DEFAULT_AVATAR.look,
              stage: j.level.stage,
              title: titles[0]?.title ?? null,
              items: strengths.map((p) => ({ label: STRENGTH_COPY[p.key].label, rankLine: who(p) })),
              scopeNote,
            }}
          />
        </>
      )}
    </section>
  );
}

/**
 * 카드 맨 위 "내 자리": 상위 몇 %를 크게, 그 아래 앞뒤로 늘어선 줄 위에 내 햄스터.
 * 종합 자리가 50% 밖이면 가장 앞선 항목, 그것도 없으면 가장 많이 오른 항목을 보여 준다 (core/peerStanding.ts).
 */
function StandingHero({ headline: h, change, look, stage }: { headline: StandingHeadline; change: RankChange | null; look: Parameters<typeof Character>[0]['avatar']; stage: number }) {
  const big = h.kind === 'risen' ? h.up : h.top;
  // 줄 위 햄스터 자리: 왼쪽이 뒤, 오른쪽이 앞
  const at = h.kind === 'risen' ? null : Math.max(4, Math.min(96, 100 - h.top));
  const up = change && change.up >= 5 ? change : null;
  return (
    <div className={`standing standing--${h.kind}`}>
      <p className="standing-who">{h.kind === 'item' ? `${STRENGTH_COPY[h.key].label}` : h.kind === 'risen' ? `${STRENGTH_COPY[h.key].label}` : `${h.who} 중`}</p>
      <p className="standing-big">
        {h.kind === 'risen' ? (
          <>
            <CountUp value={big} ms={900} />
            <small>% 앞으로 왔어요</small>
          </>
        ) : (
          <>
            <small>상위 </small>
            <CountUp value={big} ms={900} />
            <small>%</small>
          </>
        )}
      </p>
      {at !== null && (
        <div className="standing-line" aria-hidden>
          <span className="standing-fill" style={{ width: `${at}%` }} />
          <span className="standing-me" style={{ left: `${at}%` }}>
            <Character avatar={look} stage={stage} size={46} still />
          </span>
          <span className="standing-end standing-end--back">뒤</span>
          <span className="standing-end standing-end--front">앞</span>
        </div>
      )}
      <p className="small muted standing-note">{standingHeadlineNote(h)}</p>
      {up && (
        <p className="small strength-up">
          <TrendingUp size={14} aria-hidden />
          {`${up.days}일 전보다 ${up.up}% 앞으로 왔어요`}
        </p>
      )}
    </div>
  );
}
