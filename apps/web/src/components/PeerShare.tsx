import { useEffect, useMemo, useState } from 'react';
import { Check, Users } from 'lucide-react';
import { docFitRankLine, docFitScore, nextDocFitRow, peerQuestionNote, prepCounts, prepRankLine, PREP_NUDGE_LINE, type DocFitRow, type Goal, type InterviewQuestion, type PeerRoundStat, type Quest } from '@cc/core';
import { setPeerConsent, submitPrep, trackDocFit, usePeerConsent, usePeerQuestions, type PrepResult } from '../lib/peer.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { toast } from '../lib/celebrate.ts';
import '../peer.css';

/**
 * 다른 지원자와 나누기 화면 조각.
 * - PeerConsentAsk: 복기를 처음 저장할 때 한 번만 묻는다 (기본 꺼짐)
 * - PeerShareSettings: 설정에서 끄고 지우기
 * - PeerQuestions: 회사 알아보기와 연습에서 "이 회사 1차 면접을 본 N명 중 M명이 받은 질문"
 * - PrepStanding: 준비하기 단계의 서류 채점표와 준비한 양 순위
 */

const CONSENT_LINES = [
  '면접에서 받은 질문 문장과 결과만 이름 없이 나눠요. 이름이나 연락처, 학교처럼 나를 알아볼 수 있는 말은 걸러 내요.',
  '같은 회사 면접을 본 사람이 5명 넘게 모이면 "몇 명 중 몇 명이 받은 질문"으로 보여 줘요.',
  '준비한 양(모의면접, 다시 답하기 횟수)과 서류가 공고 요건을 채운 점수도 숫자로만 익명으로 셈에 넣어요.',
  '연습 답변 채점 평균과 말버릇 횟수, 경험 카드 수도 반올림한 숫자로만 나눠서 다른 지원자와 견준 내 강점을 보여 드려요.',
  '자소서, 이력서, 내 답변 글은 보내지 않아요. 설정에서 끄면 나눈 것도 바로 지워요.',
];

export function PeerConsentAsk({ onDone }: { onDone: (on: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const answer = async (on: boolean) => {
    setBusy(true);
    try {
      await setPeerConsent(on);
      if (on) toast('다른 지원자와 나누기를 켰어요', '설정에서 언제든 끌 수 있어요');
      onDone(on);
    } catch {
      onDone(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="peer-ask card">
      <div className="row">
        <Users size={20} aria-hidden />
        <strong>내 질문을 다른 지원자와 나눌까요?</strong>
      </div>
      <ul className="small muted peer-lines">
        {CONSENT_LINES.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="row">
        <button className="btn btn--primary btn--sm" disabled={busy} onClick={() => void answer(true)}>
          나누기
        </button>
        <button className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void answer(false)}>
          안 나눌래요
        </button>
      </div>
    </div>
  );
}

/** 설정 화면의 나누기 켜고 끄기. 끄면 서버에서 이 기기가 나눈 것을 지운다 */
export function PeerShareSettings() {
  const consent = usePeerConsent();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      await setPeerConsent(!consent);
      toast(consent ? '나누기를 끄고 나눈 것을 지웠어요' : '다른 지원자와 나누기를 켰어요');
    } catch {
      setError('서버에 연결하지 못해 지우지 못했어요. 잠시 후 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card stack">
      <h2>다른 지원자와 나누기</h2>
      <ul className="small muted peer-lines">
        {CONSENT_LINES.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="row">
        <button className={`btn ${consent ? 'btn--ghost' : ''}`} disabled={busy} onClick={() => void toggle()}>
          {consent ? '끄고 나눈 것 지우기' : '나누기 켜기'}
        </button>
        <span className="small muted">{consent ? '지금 나누고 있어요' : '지금은 나누지 않아요'}</span>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
    </section>
  );
}

const peerQuestion = (round: PeerRoundStat, i: number): InterviewQuestion => ({
  id: `peer${i + 1}`,
  text: round.questions[i].text,
  category: 'past',
  intent: `${round.round}에서 다른 지원자들이 받은 질문에 답해 보기`,
  traitsProbed: [],
  timeLimitSec: 90,
  fromPastQuestion: false,
  basis: peerQuestionNote(round.round, round.people, round.questions[i].count),
  askedBy: null,
});

/**
 * 이 회사 면접을 본 다른 지원자들이 받은 질문. 5명이 안 되면 아무것도 보이지 않는다.
 * 연습 시작: 회사 알아보기를 했으면 바로 모의면접으로, 아니면 알고 있는 질문에 넣는다
 */
export function PeerQuestions({ goal, onAddKnown }: { goal: Goal; onAddKnown?: (lines: string[]) => void }) {
  const rounds = usePeerQuestions(goal.company);
  const [settings] = useSettings();
  if (!rounds.length) return null;
  const start = (r: PeerRoundStat) => {
    if (!goal.research) {
      onAddKnown?.(r.questions.map((q) => q.text));
      toast('알고 있는 질문에 넣었어요', '모의면접에 함께 나와요');
      return;
    }
    const id = uid();
    const questions = r.questions.slice(0, 6).map((_, i) => peerQuestion(r, i));
    saveSession({
      id,
      createdAt: new Date().toISOString(),
      provider: settings.provider,
      target: { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes: goal.extraNotes, interviewType: 'mixed', questionCount: questions.length },
      insight: goal.research,
      questions,
      answers: [],
      status: 'in-progress',
      goalId: goal.id,
    });
    go(`interview/${id}`);
  };
  return (
    <div className="peer-qs">
      {rounds.map((r) => (
        <div key={r.round} className="card stack">
          <h3>{`이 회사 ${r.round}을 본 ${r.people}명이 받은 질문`}</h3>
          <ul className="list">
            {r.questions.map((q) => (
              <li key={q.text}>
                {q.text}
                <div className="muted small">{`${r.people}명 중 ${q.count}명이 받았어요`}</div>
              </li>
            ))}
          </ul>
          {(goal.research || onAddKnown) && (
            <button className="btn btn--sm" onClick={() => start(r)}>
              {goal.research ? '이 질문들로 연습하기' : '알고 있는 질문에 넣기'}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const STATE_LABEL: Record<DocFitRow['state'], string> = { filled: '채웠어요', weak: '조금 채웠어요', empty: '비었어요' };

/**
 * 준비하기 단계 카드: 서류가 공고 요건을 채운 채점표와 준비한 양.
 * 순위는 같은 공고를 준비한 사람이 20명 넘고 나누기를 켰을 때만, 늘 다음에 채울 것 하나와 함께 보여 준다.
 * 그 아래면 순위 없이 내 채점표와 지난번보다 오른 점수만.
 */
export function PrepStanding({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const consent = usePeerConsent();
  const fit = useMemo(() => docFitScore(goal, j.profile.experiences), [goal, j.profile.experiences]);
  const counts = useMemo(() => prepCounts(goal, j.sessions, j.quests), [goal, j.sessions, j.quests]);
  const [prev, setPrev] = useState<number | null>(null);
  const [rank, setRank] = useState<PrepResult | null>(null);
  useEffect(() => {
    if (fit) setPrev(trackDocFit(goal.id, fit));
  }, [goal.id, fit?.basis]);
  const sig = JSON.stringify([counts, fit?.score ?? null]);
  useEffect(() => {
    if (!consent) return setRank(null);
    let live = true;
    void submitPrep(goal, counts, fit)
      .then((r) => live && setRank(r))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [consent, goal.id, sig]);

  if (!fit && !rank?.prep) return null;
  const next = fit ? nextDocFitRow(fit) : null;
  const nextQuest = next ? quests.find((q) => q.target === next.target && (q.status === 'suggested' || q.status === 'accepted')) : undefined;
  const fillNext = () => {
    if (!nextQuest) return go('me/discover');
    if (nextQuest.status === 'suggested') j.setQuests((list) => list.map((q) => (q.id === nextQuest.id ? { ...q, status: 'accepted' } : q)));
    toast('과제로 담았어요', next!.target);
  };
  const fitLine = docFitRankLine(rank?.docFit ?? null);
  const prepLine = prepRankLine(rank?.prep ?? null);
  const up = fit && prev !== null && fit.score > prev ? fit.score - prev : 0;
  return (
    <div className="card stack prep-standing">
      {fit && (
        <>
          <h3>서류가 공고 요건을 채운 정도</h3>
          {fitLine && <p className="prep-rank-line">{fitLine}</p>}
          <div className="xp" role="progressbar" aria-label="서류가 요건을 채운 점수" aria-valuemin={0} aria-valuemax={100} aria-valuenow={fit.score}>
            <div className="xp-row">
              <span className="xp-tag">서류</span>
              <div className="xp-bar">
                <div className="xp-fill" style={{ width: `${fit.score}%` }} />
                <span className="xp-num">{fit.score} / 100</span>
              </div>
              {up > 0 && <span className="chip static">+{up}</span>}
            </div>
          </div>
          <ul className="list small fit-rows">
            {fit.rows.map((r) => (
              <li key={r.target} className={`fit-row fit-row--${r.state}`}>
                {r.state === 'filled' && <Check size={14} aria-hidden />} {r.target}
                <span className="muted">
                  {' '}
                  {r.tier === 'required' ? '필수' : '우대'}, {STATE_LABEL[r.state]}
                </span>
              </li>
            ))}
            {fit.numbered.total > 0 && (
              <li className="muted">
                요건에 이어진 경험 {fit.numbered.total}개 중 {fit.numbered.with}개에 성과 숫자가 있어요
              </li>
            )}
            <li className="muted">{fit.doc ? '이 회사 서류를 마쳤어요' : '이 회사 서류는 아직이에요'}</li>
          </ul>
          {next && (
            <button className="btn btn--sm" onClick={fillNext}>
              {nextQuest ? (nextQuest.status === 'accepted' ? `"${next.target}" 과제 하는 중이에요` : `"${next.target}" 과제로 채우기`) : `"${next.target}" 경험 찾기`}
            </button>
          )}
        </>
      )}
      {prepLine && (
        <>
          <h3>준비한 양</h3>
          <p className="small prep-rank-line">{prepLine}</p>
          {rank?.prep?.top !== null && rank?.prep?.nudge && <p className="small muted">{PREP_NUDGE_LINE[rank.prep.nudge]}</p>}
        </>
      )}
    </div>
  );
}
