import { useEffect, useMemo, useState } from 'react';
import { Building2, Check, Users } from 'lucide-react';
import { cleanRequirement, docFitRankLine, goalSessions, docFitScore, nextDocFitRow, peerQuestionNote, peerReqRows, pickReqEdges, prepCounts, prepRankLine, reqShareNote, requirementKey, PREP_NUDGE_LINE, type DocFitRow, type Goal, type InterviewQuestion, type OverallPart, type PassedKey, type PeerRoundStat, type PeerReqShare, type Quest, type RankChange, askedPeerQuestion, unseenPeerQuestions, unseenQuestionLine, paceLine, companyStandingLine } from '@cc/core';
import { overallRankChange, setPeerConsent, submitPrep, trackDocFit, usePeerConsent, usePeerQuestions, type PrepResult } from '../lib/peer.ts';
import { OverallPlace, PassedCompare, ReqEdges } from './PeerPosting.tsx';
import { PaceCurveChart } from './PeerVersus.tsx';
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
 * - PrepStanding: 준비하기 단계의 서류 채점표와 준비한 양 순위, 같은 공고를 준비한 사람들과 견준 자리와 차별점 (PeerPosting.tsx)
 */

const CONSENT_LINES = [
  '면접에서 받은 질문 문장과 결과만 이름 없이 나눠요. 이름이나 연락처, 학교처럼 나를 알아볼 수 있는 말은 걸러 내요.',
  '같은 회사 면접을 본 사람이 5명 넘게 모이면 "몇 명 중 몇 명이 받은 질문"으로 보여 줘요.',
  '준비한 양(모의면접, 다시 답하기 횟수)과 서류가 공고 요건을 채운 점수도 숫자로만 익명으로 셈에 넣어요.',
  '연습 답변 채점 평균과 말버릇 횟수, 경험 카드 수도 반올림한 숫자로만 나눠서 다른 지원자와 견준 내 강점을 보여 드려요.',
  '공고에서 뽑은 요건 문장을 짧게 줄인 것과 그 요건을 채웠는지, 이 공고의 마지막 전형 결과(붙었는지)도 이름 없이 나눠요. 같은 공고를 준비한 사람들과 견준 내 자리를 보여 드려요.',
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
export function PeerShareSettings({ bare }: { bare?: boolean } = {}) {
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
      {!bare && <h2>다른 지원자와 나누기</h2>}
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

const peerQuestion = (round: PeerRoundStat, q: PeerRoundStat['questions'][number], i: number): InterviewQuestion => ({
  id: `peer${i + 1}`,
  text: q.text,
  category: 'past',
  intent: `${round.round}에서 다른 지원자들이 받은 질문에 답해 보기`,
  traitsProbed: [],
  timeLimitSec: 90,
  fromPastQuestion: false,
  basis: peerQuestionNote(round.round, round.people, q.count),
  askedBy: null,
});

/** 이 목표(같은 회사)로 본 모의면접에서 내가 실제로 답한 질문 글 */
function askedTextsFor(goal: Goal, sessions: { goalId?: string; target: { company: string }; questions: InterviewQuestion[]; answers: { questionId: string }[] }[]): string[] {
  const company = goal.company.trim();
  return sessions
    .filter((x) => x.goalId === goal.id || (company && x.target.company.trim() === company))
    .flatMap((x) => x.questions.filter((q) => x.answers.some((a) => a.questionId === q.id)).map((q) => q.text));
}

/**
 * 이 회사 면접을 본 다른 지원자들이 받은 질문. 5명이 안 되면 아무것도 보이지 않는다.
 * 연습 시작: 회사 알아보기를 했으면 바로 모의면접으로, 아니면 알고 있는 질문에 넣는다
 */
export function PeerQuestions({ goal, onAddKnown }: { goal: Goal; onAddKnown?: (lines: string[]) => void }) {
  const rounds = usePeerQuestions(goal.company);
  const [settings] = useSettings();
  const j = useJourney();
  const asked = useMemo(() => askedTextsFor(goal, j.sessions), [goal, j.sessions]);
  const unseen = useMemo(() => unseenPeerQuestions(rounds, asked), [rounds, asked]);
  if (!rounds.length) return null;
  // 안 받아 본 질문을 앞에 둔다
  const ordered = (r: PeerRoundStat) => [...r.questions].sort((a, b) => Number(askedPeerQuestion(a.text, asked)) - Number(askedPeerQuestion(b.text, asked)));
  const start = (r: PeerRoundStat) => {
    const qs = ordered(r);
    if (!goal.research) {
      onAddKnown?.(qs.map((q) => q.text));
      toast('알고 있는 질문에 넣었어요', '모의면접에 함께 나와요');
      return;
    }
    const id = uid();
    const questions = qs.slice(0, 6).map((q, i) => peerQuestion(r, q, i));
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
  // 맨 위 한 줄은 면접 전형 질문에서 고른다 (인적성은 글로 답하는 질문이라 모의면접과 맞지 않다)
  const top = unseen.find((q) => q.round !== '인적성');
  return (
    <div className="peer-qs">
      {top && top.count / top.people >= 0.4 && (
        <div className="peer-unseen">
          <strong>{`"${top.text}"`}</strong>
          <span className="small">{unseenQuestionLine(top)}</span>
        </div>
      )}
      {rounds.map((r) => {
        const fresh = r.questions.filter((q) => !askedPeerQuestion(q.text, asked)).length;
        return (
        <div key={r.round} className="card stack">
          <h3>{`이 회사 ${r.round}을 본 ${r.people}명이 받은 질문`}</h3>
          <ul className="list">
            {r.questions.map((q) => {
              const seen = askedPeerQuestion(q.text, asked);
              return (
                <li key={q.text} className={seen ? 'peer-q-seen' : undefined}>
                  {q.text}
                  <div className="muted small">
                    {`${r.people}명 중 ${q.count}명이 받았어요`}
                    {seen ? <span className="peer-q-tag peer-q-tag--seen">받아 봤어요</span> : fresh < r.questions.length && <span className="peer-q-tag">아직 못 받아 봤어요</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          {(goal.research || onAddKnown) && (
            <button className="btn btn--sm" onClick={() => start(r)}>
              {goal.research ? (fresh && fresh < r.questions.length ? '안 받아 본 질문부터 연습하기' : '이 질문들로 연습하기') : '알고 있는 질문에 넣기'}
            </button>
          )}
        </div>
        );
      })}
    </div>
  );
}

const STATE_LABEL: Record<DocFitRow['state'], string> = { filled: '채웠어요', weak: '조금 채웠어요', empty: '비었어요' };

/** 채점표의 요건 문장을 나눈 요건과 맞추는 열쇠 (보낼 때와 같은 다듬기를 거친다) */
const rowKey = (target: string) => requirementKey(cleanRequirement(target) ?? target);

/**
 * 준비하기 단계 카드: 같은 공고를 준비한 사람들과 견준 내 자리, 서류의 차별점, 붙은 사람들의 준비한 양,
 * 그 아래 서류가 공고 요건을 채운 채점표와 준비한 양.
 * 견준 숫자는 나누기를 켰고 서버가 사람 수를 넘겼다고 보낸 것만 보여 주고, 늘 다음에 할 것 하나와 함께 둔다.
 * 그 아래면 순위 없이 내 채점표와 지난번보다 오른 점수만.
 */
export function PrepStanding({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const consent = usePeerConsent();
  const fit = useMemo(() => docFitScore(goal, j.profile.experiences), [goal, j.profile.experiences]);
  const counts = useMemo(() => prepCounts(goal, j.sessions, j.quests), [goal, j.sessions, j.quests]);
  const [prev, setPrev] = useState<number | null>(null);
  const [rank, setRank] = useState<PrepResult | null>(null);
  const [change, setChange] = useState<RankChange | null>(null);
  const [rowsOpen, setRowsOpen] = useState(false);
  useEffect(() => {
    if (fit) setPrev(trackDocFit(goal.id, fit));
  }, [goal.id, fit?.basis]);
  const sig = JSON.stringify([counts, fit?.score ?? null, fit?.basis ?? null]);
  useEffect(() => {
    if (!consent) {
      setRank(null);
      setChange(null);
      return;
    }
    let live = true;
    void submitPrep(goal, counts, fit)
      .then((r) => {
        if (!live) return;
        setRank(r);
        // submitPrep가 오늘 자리를 기록에 남긴 뒤라 지난 기록과 견줄 수 있다
        setChange(r?.overall ? overallRankChange(goal.id) : null);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [consent, goal.id, sig]);

  const mine = useMemo(() => peerReqRows(fit), [fit]);
  const reqs = useMemo(() => rank?.reqs ?? [], [rank]);
  const { edges, gap } = useMemo(() => pickReqEdges(mine, reqs), [mine, reqs]);
  const shareOf = useMemo(() => new Map<string, PeerReqShare>(reqs.map((r) => [r.key, r])), [reqs]);

  if (!fit && !rank?.prep && !rank?.overall && !rank?.passed && !rank?.pace && !rank?.paceCurve && !rank?.company) return null;
  const next = fit ? nextDocFitRow(fit) : null;
  const openQuestFor = (target: string) => quests.find((q) => q.target === target && (q.status === 'suggested' || q.status === 'accepted'));
  /** 요건 하나를 과제로 담는다. 이어진 과제가 없으면 경험 찾기로 */
  const fillTarget = (target: string) => {
    const q = openQuestFor(target);
    if (!q) return go('me/discover');
    if (q.status === 'suggested') j.setQuests((list) => list.map((x) => (x.id === q.id ? { ...x, status: 'accepted' } : x)));
    toast('과제로 담았어요', target);
  };
  const fillLabel = (target: string) => {
    const q = openQuestFor(target);
    return q ? (q.status === 'accepted' ? `"${target}" 과제 하는 중이에요` : `"${target}" 과제로 채우기`) : `"${target}" 경험 찾기`;
  };
  const nextQuest = next ? openQuestFor(next.target) : undefined;
  const fillNext = () => (next ? fillTarget(next.target) : go('me/discover'));
  // 다시 답하기는 이 목표의 가장 최근 모의면접 결과에서
  const lastSession = goalSessions(j.sessions, goal.id)
    .filter((s) => s.status === 'completed')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const retry = () => go(lastSession ? `report/${lastSession.id}/retry` : `goal/${goal.id}/practice/answers`);
  const mock = () => go(`goal/${goal.id}/practice`);
  const letterHref = `#/goal/${goal.id}/${goal.formRewrite?.items.some((it) => it.text.trim()) || goal.tailored?.length ? 'tailor' : 'form'}`;
  const letter = { label: letterHref.endsWith('tailor') ? '공고에 맞춰 고치러 가기' : '자소서 쓰러 가기', href: letterHref };
  const onLag = (part: OverallPart) => (part === 'doc' ? fillNext() : part === 'prep' ? mock() : retry());
  const onPassed = (key: PassedKey) => {
    if (key === 'interviews') return mock();
    if (key === 'retries') return retry();
    if (key === 'docFit') return fillNext();
    if (key === 'doc') return go(letterHref.slice(2));
    // 필수 과제: 아직 담지 않은 필수 과제 하나를 담는다
    const pick = quests.find((q) => q.tier === 'required' && q.status === 'suggested');
    if (pick) {
      j.setQuests((list) => list.map((q) => (q.id === pick.id ? { ...q, status: 'accepted' } : q)));
      toast('과제로 담았어요', pick.title);
    } else document.querySelector('.prep-summary, .prep-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // 채점표 요건 문장과 이어진 원래 요건 (빈 요건 버튼에 쓴다)
  const gapTarget = gap ? (fit?.rows.find((r) => rowKey(r.target) === requirementKey(gap.row.text))?.target ?? gap.row.text) : null;
  const fitLine = docFitRankLine(rank?.docFit ?? null);
  const prepLine = prepRankLine(rank?.prep ?? null);
  const pace = paceLine(rank?.pace ?? null, counts);
  const companyLine = companyStandingLine(goal.company, rank?.company);
  const paceEl = pace && (
    <div className={`prep-pace${pace.nudge ? ' prep-pace--nudge' : ''}`}>
      <Users size={16} aria-hidden />
      <p>{pace.text}</p>
      {pace.nudge && (
        <button className="btn btn--primary btn--sm" onClick={pace.nudge === 'interviews' ? mock : retry}>
          {pace.nudge === 'interviews' ? '모의면접 보기' : '다시 답하기'}
        </button>
      )}
    </div>
  );
  const up = fit && prev !== null && fit.score > prev ? fit.score - prev : 0;
  // 견준 조각이 하나라도 있으면 요건 줄은 접어 둔다 (카드가 너무 길지 않게)
  const compared = !!rank?.overall || edges.length > 0 || !!gap || !!rank?.passed;
  const rowsShown = !compared || rowsOpen;
  return (
    <div className="card stack prep-standing">
      {rank?.overall && <OverallPlace rank={rank.overall} change={change} onLag={onLag} />}
      {companyLine && (
        <div className="prep-pace">
          <Building2 size={16} aria-hidden />
          <p>{companyLine}</p>
        </div>
      )}
      {/* 남은 날 곡선이 있으면 비슷한 날 한 줄은 곡선 아래에 둔다 */}
      {rank?.paceCurve ? (
        <PaceCurveChart curve={rank.paceCurve} onMock={mock}>
          {paceEl || undefined}
        </PaceCurveChart>
      ) : (
        paceEl
      )}
      <ReqEdges edges={edges} gap={gap} letter={letter} gapLabel={gapTarget ? fillLabel(gapTarget) : '경험 찾기'} onGap={() => (gapTarget ? fillTarget(gapTarget) : go('me/discover'))} />
      {rank?.passed && <PassedCompare pattern={rank.passed} counts={counts} myFit={fit?.score ?? null} onAction={onPassed} />}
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
          {compared && (
            <button className="btn btn--ghost btn--sm pp-more" aria-expanded={rowsOpen} onClick={() => setRowsOpen(!rowsOpen)}>
              {rowsOpen ? '요건 접기' : `요건 ${fit.rows.length}개 하나씩 보기`}
            </button>
          )}
          {rowsShown && (
            <ul className="list small fit-rows">
              {fit.rows.map((r) => {
                const share = shareOf.get(rowKey(r.target));
                return (
                  <li key={r.target} className={`fit-row fit-row--${r.state}`}>
                    {r.state === 'filled' && <Check size={14} aria-hidden />} {r.target}
                    <span className="muted">
                      {' '}
                      {r.tier === 'required' ? '필수' : '우대'}, {STATE_LABEL[r.state]}
                    </span>
                    {share && <span className="fit-share">{reqShareNote(share)}</span>}
                  </li>
                );
              })}
              {fit.numbered.total > 0 && (
                <li className="muted">
                  요건에 이어진 경험 {fit.numbered.total}개 중 {fit.numbered.with}개에 성과 숫자가 있어요
                </li>
              )}
              <li className="muted">{fit.doc ? '이 회사 서류를 마쳤어요' : '이 회사 서류는 아직이에요'}</li>
            </ul>
          )}
          {next && (
            <button className="btn btn--sm" onClick={fillNext}>
              {nextQuest ? fillLabel(next.target) : `"${next.target}" 경험 찾기`}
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
