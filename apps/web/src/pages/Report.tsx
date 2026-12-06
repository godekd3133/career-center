import { ArrowLeft, Check, ChevronRight, FileText, Quote, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { withJosa, mainAnswered, verdictReady, decideNextOne, docMismatches, earlierAnswer, experienceLoopPick, isDailySession, retryTarget, retryTargetOf, updateWeaknessMap, sessionChecks, deliveryCounts, fillersCount, focusCheck, growthMoments, isDrill, topFixOf, writingHabits, type AnswerRecord, type InterviewSession, type NextOne, type SpeechMetrics } from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, readWeakness, removeSession, restoreSession, saveSession, useSessions, useSettings, writeWeakness } from '../lib/store.ts';
import { exportSessionTranscript } from '../lib/transcriptExport.ts';
import { forWeakness } from '../lib/answerEval.ts';
import { toast } from '../lib/celebrate.ts';
import { go } from '../lib/router.ts';
import { useJourney } from '../lib/journey.ts';
import { InsightView } from '../components/InsightView.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import { cancelSummary, runSummary, useSummaryJob } from '../lib/summaryJob.ts';
import { Missing } from '../components/Missing.tsx';
import { ReportPage as Sheet, ReportSection, ReportSheet, ReportStats } from '../components/report-sheet';
import { LEVEL_LABEL, QuestionReport } from './report/QuestionReport.tsx';
import { NextStep } from './report/NextStep.tsx';
import { CareerLoopBar } from '../components/CareerLoopBar.tsx';
import { InfoSheet } from '../components/unfold/InfoSheet.tsx';
import { DailyNudge } from './report/DailyNudge.tsx';
import { TopRetry } from './report/TopRetry.tsx';
import { DocMismatch } from './report/DocMismatch.tsx';
import { ScreenGapsCard } from './ScreenAsk.tsx';
import { XpGauge } from '../components/XpGauge.tsx';
import { DemoSpeechExample } from '../lib/demoSlots.ts';
import '../rehearsal.css';
import '../reportReveal.css';
import '../reportPaper.css';
import '../reportPages.css';
import { CountUp } from '../components/CountUp.tsx';
import { Coach } from '../components/Character.tsx';
import { InterviewPeerLineFor } from '../components/InterviewPeerLine.tsx';

/** 판정을 한 번 받아 보려 했다는 표시. 실패했어도 열 때마다 다시 부르지 않는다 (AI 한도를 쓰니까) */
type WithVerdictTry = InterviewSession & { verdictTriedAt?: string };

/** 판정을 보여 줄 면접인지. 모의면접은 절반 넘게 답했을 때만 (한두 개 답하고 그만둔 면접에 도장을 찍지 않는다) */
const judgeable = (session: InterviewSession) => !!session.single || isDrill(session) || verdictReady(session);

const VERDICT = {
  pass: { label: '합격 쪽', title: '다음 전형 갈 만해요', badge: 'lv-strong' },
  borderline: { label: '보류', title: '아슬아슬해요', badge: 'lv-partial' },
  notYet: { label: '불합격 쪽', title: '아직 부족해요', badge: 'lv-missing' },
} as const;

export function ReportPage({ sessionId, retry = false, retryQuestionId }: { sessionId: string; retry?: boolean; retryQuestionId?: string }) {
  const [session, setSession] = useState<InterviewSession | undefined>(() => getSession(sessionId));
  // 오늘 할 일이나 연습 탭에서 "다시 답하기"로 들어오면 맨 위 다시 답하기를 연 채로 시작한다
  const [retryOpen, setRetryOpen] = useState(retry);
  // 점수와 나머지 평가, 참고한 회사 정보는 화면에 늘 펼치지 않고 아래에서 올라오는 창으로 본다
  const [sheet, setSheet] = useState<'insight' | null>(null);
  // 리포트는 한 장씩 넘겨 본다. 정리가 늦게 와서 장이 늘어도 보던 장에 머물게 번호 대신 장 이름으로 기억한다
  // 다시 답하기로 들어오면 고칠 하나 장부터
  const [pageKey, setPageKey] = useState<string>(retry ? 'fix' : 'cover');
  // 전체 정리는 화면과 따로 돈다. 면접이 끝나면 정리를 기다리지 않고 여기로 오고, 정리는 오는 대로 채운다
  const summarizing = useSummaryJob(sessionId);
  const [settings] = useSettings();
  const j = useJourney();
  // 면접을 마친 뒤 늦게 온 평가는 저장소에 바로 들어간다. 바뀌면 다시 읽어 채운다
  const [stored] = useSessions();
  useEffect(() => {
    const latest = stored.find((x) => x.id === sessionId);
    if (latest && session && latest !== session && JSON.stringify(latest.answers) !== JSON.stringify(session.answers)) setSession(latest);
  }, [stored]);
  const judging = useBusy();
  // 판정이 생기기 전에 정리한 결과는 열 때 판정만 받아서 붙인다. 이미 쓴 정리는 그대로 둔다
  const addVerdict = () =>
    judging.run(async (signal) => {
      if (!session) return;
      // 받기 전에 표시부터 남긴다. 받는 도중에 화면을 나가도 다음에 열 때 다시 부르지 않게
      const marked: WithVerdictTry = { ...(getSession(session.id) ?? session), verdictTriedAt: new Date().toISOString() };
      saveSession(marked);
      setSession(marked);
      const { verdict } = await api.summary(session.provider, session.target, session.insight, session.answers, settings.coachTone, signal);
      const latest = getSession(session.id) ?? session;
      if (!latest.summary) return;
      const next = { ...latest, summary: { ...latest.summary, verdict } };
      saveSession(next);
      setSession(next);
    });
  useEffect(() => {
    if (session?.summary && !session.summary.verdict && session.provider !== 'demo' && session.answers.length > 0 && judgeable(session) && !(session as WithVerdictTry).verdictTriedAt) void addVerdict();
    // 결과를 열 때 한 번만
  }, [session?.id]);
  // 정리가 끝나면 저장된 기록을 다시 읽어 채운다
  useEffect(() => {
    if (summarizing.busy) return;
    const latest = getSession(sessionId);
    if (latest && latest.summary !== session?.summary) setSession(latest);
  }, [summarizing.busy]);
  if (!session) return <Missing title="결과를 찾을 수 없어요" detail="기록이 지워졌거나 다른 기기에서 한 연습이에요." href="#/practice" label="연습으로 가기" />;

  const update = (s: InterviewSession) => {
    saveSession(s);
    setSession(s);
  };
  // 기록 지우기: 묻고 지운 뒤 잠깐 되돌릴 수 있게 한다. 약점 지도에 쌓인 것은 그대로 둔다
  const removeThis = () => {
    if (!confirm('이 면접 기록을 지울까요? 약점 지도에 쌓인 내용은 그대로 남아요.')) return;
    const removed = removeSession(session.id);
    if (!removed) return;
    toast('면접 기록을 지웠어요', `${session.target.company} ${session.target.role}`, { ms: 6000, action: { label: '되돌리기', run: () => restoreSession(removed) } });
    go(session.goalId ? `goal/${session.goalId}` : 'practice');
  };
  const verdictTried = !!(session as WithVerdictTry).verdictTriedAt;
  const groups = session.questions
    .map((q) => ({ q, attempts: session.answers.filter((a) => a.questionId === q.id) }))
    .filter((g) => g.attempts.length > 0);
  const allFirst = groups.map((g) => g.attempts[0]);
  // 말하기 점수는 말로 답한 문항만으로 낸다 (글로 답한 문항은 시간과 말버릇을 재지 않는다)
  const first = allFirst.filter((a) => !a.typed);
  const typedCount = allFirst.length - first.length;
  // 점수는 매길 만큼 말한 답변만, 말버릇은 말한 그대로 받아 적은 답변만 평균 낸다
  const scored = first.filter(deliveryCounts);
  const wordy = first.filter(fillersCount);
  const avgOf = (xs: AnswerRecord[], f: (m: SpeechMetrics) => number) => (xs.length ? Math.round((xs.reduce((s, a) => s + f(a.metrics), 0) / xs.length) * 10) / 10 : '-');
  const avg = (f: (m: SpeechMetrics) => number) => avgOf(scored, f);
  const fillerTop = new Map<string, number>();
  first.forEach((a) => a.metrics.fillers.forEach((f) => fillerTop.set(f.word, (fillerTop.get(f.word) ?? 0) + f.count)));
  // 글로 답한 문항에서도 보이는 군말과 흐린 말끝
  const written = allFirst.filter((a) => a.typed).map((a) => writingHabits(a.transcript));
  const writtenTop = new Map<string, number>();
  written.forEach((h) => h.fillers.forEach((f) => writtenTop.set(f.word, (writtenTop.get(f.word) ?? 0) + f.count)));
  const writtenHedges = written.reduce((x, h) => x + h.hedgeCount, 0);
  const s = session.summary;
  const drill = isDrill(session);
  // 맨 위에 둘 고칠 점 하나: 실제로 한 말, 무엇이 문제인지, 바꾼 문장
  const fix = topFixOf(session);
  // 다음 면접에서 지킬 것(타입 이름은 NextOne): AI 정리가 정한 행동, 없으면 이번에 걸린 약점 중 가장 자주 나온 것. 다음 면접 시작 화면에 다시 보여 준다
  const nextOne: NextOne | null = session.nextOne ?? decideNextOne(session, j.weakness);
  const check = focusCheck(session);
  const moments = growthMoments(session, j.sessions);
  const dayLabel = new Date(session.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }).replace(/\s/g, '');
  // PDF를 못 보낼 때 대신 보내는 글
  const shareText = [`${session.target.company} ${session.target.role} ${drill ? '면접 연습' : session.target.format === 'ai' ? 'AI 면접 연습' : '모의면접'} 결과예요.`, s?.overallScore != null ? `종합 ${s.overallScore}점` : '', nextOne ? `다음 연습에서 고칠 점: ${nextOne.title}` : '', s?.headline ?? '']
    .filter(Boolean)
    .join('\n');

  // 맨 위 고칠 점과 같은 질문. 여기서 다시 답해야 첫 시도와 나란히 비교된다
  // 경험을 채우고 돌아왔으면(주소에 질문이 있거나 돌아보기에 채운 기록이 있으면) 그 경험으로 답했던 질문을 다시 답한다
  const loopPick = experienceLoopPick(session, j.cards);
  const loopQid = retryQuestionId ?? (loopPick && session.loopReview?.filledAt && !session.loopReview.skippedAt ? loopPick.questionId : undefined);
  const loopTarget = loopQid ? retryTargetOf(session, loopQid) : null;
  const target = loopTarget ?? retryTarget(session);
  const retryDone = (rec: AnswerRecord | null) => {
    setRetryOpen(false);
    if (!rec) return;
    // 다시 답한 결과도 약점 지도에 반영해 고친 만큼 줄어들게 한다
    writeWeakness(updateWeaknessMap(readWeakness(), [forWeakness(rec)]));
    const latest = getSession(session.id) ?? session;
    update({ ...latest, answers: [...latest.answers, rec] });
  };
  // 서류와 다르게 말한 곳과 외운 말투는 문항 카드에서 빼고 위로 모은다
  const mismatches = docMismatches(session);
  const mismatchSection = mismatches.length > 0 && (
    <ReportSection title={mismatches.some((m) => m.issues.length) ? '내 서류와 다르게 말한 곳' : '외운 글처럼 들린 답'}>
      <p className="muted small">면접관은 서류를 옆에 두고 들어요. 다르게 말하면 꼭 되물어요.</p>
      <DocMismatch session={session} onRetried={retryDone} />
    </ReportSection>
  );
  const topRetry = target && <TopRetry target={target} session={session} open={retryOpen} onOpen={() => setRetryOpen(true)} onDone={retryDone} />;

  const resummarize = () => void runSummary(session.id);
  // 정리를 기다리는 동안 AI가 채울 자리
  const pending = !s && summarizing.busy;

  // 전체 정리를 장마다 나눠 보여 준다: 판정, 그다음 고칠 것, 회사가 찾는 모습, 말하기 습관
  const canJudge = judgeable(session);
  const verdict = canJudge ? s?.verdict : undefined;
  const told = mainAnswered(session);
  const verdictBody = s && (
    !canJudge ? (
      <>
        <span className="badge">판정 보류</span>
        <p>
          질문 {told.total}개 중 {told.answered}개에 답하고 마쳤어요. 판정은 절반 넘게 답해야 내려요.
        </p>
        <p className="muted">{s.headline}</p>
      </>
    ) : 
    <>
      {!s.verdict && session.provider !== 'demo' && (judging.busy || judging.error || verdictTried) && (
        <>
          {judging.busy ? (
            <InlineWaiting text="이번 답변으로 면접관 판정을 내리고 있어요." onCancel={() => judging.cancel()} />
          ) : (
            <>
              <div className="alert">{judging.error || '지난번에 판정을 받지 못했어요. 한 번 더 받아 볼 수 있어요.'}</div>
              <button className="btn" onClick={addVerdict}>
                <RotateCcw size={15} /> 판정 다시 받기
              </button>
            </>
          )}
        </>
      )}
      {s.verdict && (
        <>
          <span className={`badge ${VERDICT[s.verdict.level].badge}`}>{VERDICT[s.verdict.level].label}</span>
          <ul className="verdict-reasons">
            {s.verdict.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {s.verdict.levelUp && (
            <p className="verdict-up">
              <strong>{s.verdict.level === 'pass' ? '확실히 붙으려면' : '한 단계 올라가려면'}</strong> {s.verdict.levelUp}
            </p>
          )}
          <p className="muted small">이번 답변만 보고 내린 판정이에요. 실제 결과는 다른 지원자와 전형에 따라 달라져요.</p>
        </>
      )}
      {!s.verdict && !(judging.busy || judging.error || verdictTried) && <p className="muted">{s.headline}</p>}
    </>
  );
  const fillers = [...fillerTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const writtenFillers = [...writtenTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const verdictTitle = verdict ? `면접관이 보기엔 ${VERDICT[verdict.level].title}` : !canJudge ? '이번엔 판정하지 않았어요' : '면접관이 보기엔';
  const fixPage = fix ? (
    <ReportSection tone="sun" eyebrow="먼저 고칠 점" title={fix.problem}>
      {fix.why && <p className="fix-why">{fix.why}</p>}
      {fix.quote && (
        <blockquote className="fix-quote">
          <Quote size={16} aria-hidden />
          <span>{fix.quote}</span>
          {fix.n > 0 && <em className="muted small">{fix.n}번 질문에서 이렇게 말했어요</em>}
        </blockquote>
      )}
      {/* 같은 약점이 되풀이된 다른 답. 한 번의 실수가 아니라 버릇이라는 걸 보여 준다 */}
      {(fix.repeats?.length ?? 0) > 0 && (
        <ul className="fix-repeats small">
          {fix.repeats!.map((r) => (
            <li key={r.n}>
              <b>{r.n}번 질문</b> {r.quote}
            </li>
          ))}
        </ul>
      )}
      {fix.rewrite && (
        <p className="fix-rewrite">
          <strong>이렇게 바꿔 말해 보세요</strong>
          <span>{fix.rewrite}</span>
        </p>
      )}
      {nextOne && <p className="muted small">다음 면접 시작 화면에 "{nextOne.title}"도 띄워 둘게요.</p>}
      {topRetry}
    </ReportSection>
  ) : nextOne ? (
    <ReportSection tone="sun" eyebrow="다음 연습에서 고칠 점" title={nextOne.title}>
      {nextOne.key ? <span className="chip static">약점 지도: {nextOne.label}</span> : s?.topPriorities[0] && <p className="muted">{s.topPriorities[0]}</p>}
      <p className="muted small">{nextOne.key ? '다음 면접을 시작할 때 다시 보여 드리고, 끝나면 지켰는지 알려 드릴게요.' : '다음 면접을 시작할 때 다시 보여 드릴게요.'}</p>
      {topRetry}
    </ReportSection>
  ) : s ? (
    // 예전 보고서에는 nextOne이 없어서 첫 우선순위의 첫 문장으로
    <ReportSection tone="sun" eyebrow="다음 연습에서 고칠 점" title={(s.topPriorities[0] ?? s.headline).split(/(?<=[.!?])\s/)[0]}>
      <p className="muted">{s.headline}</p>
      {topRetry}
    </ReportSection>
  ) : topRetry ? (
    <ReportSection tone="sun" title="한 번 더 답해 봐요">
      {topRetry}
    </ReportSection>
  ) : null;
  const more = session.drill === 'screens' || sessionChecks(session).length > 0 || !!session.reverseTurn?.answer || !drill;

  // 장 순서: 한눈에, 고칠 하나, 서류와 다른 곳, 판정, 더 고칠 것, 회사가 찾는 모습, 말하기, 질문마다, 더 볼 것, 다음 할 일
  const pageKeys: string[] = [];
  const P = (key: string, on: unknown) => (on ? (pageKeys.push(key), true) : false);
  const openRetry = () => {
    setRetryOpen(true);
    setPageKey('fix');
  };
  const pages = [
    P('cover', true) && (
      <Sheet key="cover" label="점수">
        {DemoSpeechExample && typedCount > 0 && <DemoSpeechExample />}
        {pending && <SummaryWaiting onCancel={() => cancelSummary(session.id)} />}
        <ReportStats
          items={[
            {
              label: '종합',
              value:
                s?.overallScore != null ? (
                  <b key="score" className="rs-score-pop">
                    <CountUp value={s.overallScore} ms={1100} />
                  </b>
                ) : pending ? (
                  <span className="sk-line" aria-label="정리하는 중" />
                ) : (
                  '-'
                ),
              unit: s?.overallScore != null ? '점' : undefined,
              big: true,
            },
            ...(first.length > 0
              ? [
                  { label: '전달력', value: ((v) => (typeof v === 'number' ? Math.round(v) : v))(avg((m) => m.deliveryScore)) },
                  { label: '말버릇', value: avgOf(wordy, (m) => m.fillerPerMin), unit: wordy.length > 0 ? '번/분' : undefined },
                  { label: '시간 초과', value: first.filter((a) => a.metrics.timeStatus === 'over').length, unit: `/${first.length}` },
                  { label: '말 끊김', value: first.reduce((x, a) => x + a.metrics.longPauses, 0) },
                ]
              : []),
          ]}
        />
        {(typedCount > 0 || session.provider === 'demo') && (
          <div className="rs-cover-notes">
            {typedCount > 0 && <p className="muted small">{first.length ? `글로 답한 ${typedCount}문항은 말버릇과 시간을 재지 않았어요.` : '글로 답해서 말버릇과 시간은 재지 않았어요. 다음엔 소리 내어 답해 보세요.'}</p>}
            {session.provider === 'demo' && <div className="note">AI 없이 본 예전 결과예요. 말하기 기록은 실제로 잰 값이에요.</div>}
          </div>
        )}
      </Sheet>
    ),
    // 자소서 질문 하나만 답했으면 서류와 다른 곳이 가장 먼저 볼 것이다
    P('mismatch-first', session.single && mismatchSection) && (
      <Sheet key="mismatch-first" label="서류와 다른 곳">
        {mismatchSection}
      </Sheet>
    ),
    P('fix', fixPage) && (
      <Sheet key="fix" label="고칠 점">
        {fixPage}
      </Sheet>
    ),
    P('mismatch', !session.single && mismatchSection) && (
      <Sheet key="mismatch" label="서류와 다른 곳">
        {mismatchSection}
      </Sheet>
    ),
    P('verdict', s || !session.single) && (
      <Sheet key="verdict" label={s ? '면접관 판정' : '평가'}>
        {s ? (
          <ReportSection eyebrow="면접관 판정" title={verdictTitle}>
            {verdictBody}
          </ReportSection>
        ) : pending ? (
          // 정리가 오면 점수, 판정, 회사가 찾는 모습이 이 자리에 들어온다
          <ReportSection>
            <div className="rs-skel" aria-hidden>
              <span className="sk-line" />
              <span className="sk-line" />
              <span className="sk-line short" />
            </div>
          </ReportSection>
        ) : (
          <ReportSection title="아직 전체 정리를 하지 않았어요">
            <p>정리하면 다음 연습에서 고칠 점을 모아 드려요.</p>
            {summarizing.error && <div className="alert">{summarizing.error}</div>}
            <button className="btn" onClick={resummarize}>
              <RotateCcw size={15} /> {summarizing.error ? '다시 정리하기' : '전체 정리하기'}
            </button>
          </ReportSection>
        )}
        {!session.single && !drill && <InterviewPeerLineFor session={session} ready={!pending} className="rs-peer" />}
      </Sheet>
    ),
    P('priorities', s && (s.topPriorities.length > 1 || s.nextPracticePlan.length > 0)) && (
      <Sheet key="priorities" label="더 고칠 점">
        <ReportSection title="더 고칠 점">
          {s!.topPriorities.length > 1 && (
            <ol className="rp-steps">
              {s!.topPriorities.slice(1).map((p, i) => (
                <li key={p}>
                  <span className="rp-steps-n">{i + 2}</span>
                  <span>{p}</span>
                </li>
              ))}
            </ol>
          )}
          {s!.nextPracticePlan.length > 0 && (
            <>
              <h3>다음에 연습할 것</h3>
              <ul className="rp-plan">
                {s!.nextPracticePlan.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
        </ReportSection>
      </Sheet>
    ),
    P('traits', s && s.traitCoverage.length > 0) && (
      <Sheet key="traits" label="회사가 찾는 모습">
        <ReportSection title={`${withJosa(session.target.company, '이', '가')} 찾는 모습`}>
          <TraitMap traits={s!.traitCoverage} />
        </ReportSection>
      </Sheet>
    ),
    P('delivery', s && (s.deliveryComment || fillers.length || writtenFillers.length)) && (
      <Sheet key="delivery" label="말하기 습관">
        <ReportSection title="말하기 습관">
          {s!.deliveryComment && <p>{s!.deliveryComment}</p>}
          {fillers.length > 0 && (
            <>
              <h3>자주 나온 군말</h3>
              <WordBars items={fillers} />
            </>
          )}
          {typedCount > 0 && (writtenFillers.length > 0 || writtenHedges > 0) && (
            <>
              <h3>글에서도 보인 습관</h3>
              <WordBars items={writtenHedges > 0 ? [...writtenFillers, ['흐린 말끝', writtenHedges] as [string, number]] : writtenFillers} />
            </>
          )}
        </ReportSection>
      </Sheet>
    ),
    ...groups.map(({ q, attempts }, i) =>
      P(`q-${q.id}`, true) && (
        <Sheet key={`q-${q.id}`} label={`질문 ${i + 1}`} pageBreak={i === 0}>
          <ReportSection tone="bare">
            <QuestionReport hideDocChecks n={i + 1} attempts={attempts} session={session} onUpdate={update} earlier={attempts.length === 1 ? earlierAnswer(j.sessions, session, q) : null} />
          </ReportSection>
        </Sheet>
      ),
    ),
    P('more', more) && (
      <Sheet key="more" label="더 볼 것">
        {session.drill === 'screens' && (
          <ReportSection tone="bare" title="화면마다 답하지 못한 곳">
            <ScreenGapsCard session={session} />
          </ReportSection>
        )}
        {sessionChecks(session).length > 0 && (
          // 면접관이 확신하지 못해 맞다, 틀리다를 매기지 않은 기술 내용. 외우기 전에 공식 문서로 확인할 목록
          <ReportSection title="공부할 것">
            <div className="study-list">
              <p className="muted small">면접관이 확신하지 못해 맞다, 틀리다를 매기지 않은 내용이에요. 외우기 전에 공식 문서로 확인해 보세요.</p>
              <ul>
                {sessionChecks(session).map((c) => (
                  <li key={c.text}>
                    {c.text}
                    <span className="muted small">{c.question}</span>
                  </li>
                ))}
              </ul>
            </div>
          </ReportSection>
        )}
        {session.reverseTurn?.answer && (
          <ReportSection title="마지막에 물어본 것">
            <div className="card reverse-recap">
              <p className="small muted">내 질문</p>
              <p>{session.reverseTurn.question}</p>
              <p className="small muted">면접관 답</p>
              <p>{session.reverseTurn.answer}</p>
            </div>
          </ReportSection>
        )}
        {!drill && (
          // 회사 정보는 길어서 화면에서만 보여 준다
          <ReportSection className="rs-screen-only">
            <button type="button" className="rs-open-row" onClick={() => setSheet('insight')}>
              <span>
                <strong>이번 면접에서 참고한 회사 정보</strong>
                <span className="small muted">{session.target.company} 제품, 보여 줄 모습, 직무 요건, 실제로 나왔던 질문</span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          </ReportSection>
        )}
      </Sheet>
    ),
    P('next', true) && (
      // 다음 할 일은 화면에서만. 인쇄와 PDF에는 넣지 않는다
      <Sheet key="next" label="다음 할 일" screenOnly>
        <div className="rp-next">
          {!drill && <CareerLoopBar here="review" sessionId={session.id} />}
          <NextStep session={session} onUpdate={update} nextOne={nextOne} retry={target && (target.weak || !!loopTarget) && !target.latest ? { n: target.n, voice: !import.meta.env.VITE_CC_DEMO && !!target.first.typed, open: openRetry } : null} />
          {isDailySession(session) && <DailyNudge />}
          <div className="row rp-tools">
            {/* 질문, 내 답, 평가 요약을 글 파일로. 다른 곳에 붙여 두고 고쳐 쓸 때 */}
            <button className="btn btn--ghost btn--sm" onClick={() => void exportSessionTranscript(session).then((r) => r === 'failed' && toast('파일을 만들지 못했어요', '잠시 후 다시 눌러 주세요'))}>
              <FileText size={14} /> 글로 내보내기
            </button>
            <button className="btn btn--ghost btn--sm" onClick={removeThis}>
              <Trash2 size={14} /> 이 기록 지우기
            </button>
          </div>
        </div>
      </Sheet>
    ),
  ];
  const page = Math.max(0, pageKeys.indexOf(pageKey));
  const setPage = (i: number) => setPageKey(pageKeys[i] ?? 'cover');
  return (
    <div className="page report">
      {session.goalId ? (
        <a href={`#/goal/${session.goalId}`} className="back small">
          <ArrowLeft size={16} /> {session.target.company}
        </a>
      ) : drill ? (
        <a href="#/practice" className="back small">
          <ArrowLeft size={16} /> 면접 연습
        </a>
      ) : null}
      <ReportSheet
        className="interview-report"
        paged={{ page, onPage: setPage }}
        title={`${session.target.company} ${session.target.role} ${session.single ? '자소서 질문' : drill ? '면접 연습' : session.target.format === 'ai' ? 'AI 면접' : '모의면접'}`}
        subtitle={`Lv.${j.level.level} ${j.level.stageName}`}
        date={session.createdAt}
        hamsterHappy={moments.length > 0 || !!check?.kept}
        share={{ fileName: `${session.target.company}-${drill ? '면접연습' : '모의면접'}-${dayLabel}`, text: shareText }}
        stamp={
          verdict ? (
            <div className={`rs-stamp rs-stamp--${verdict.level}`} role="img" aria-label={`면접관 판정 ${VERDICT[verdict.level].label}`}>
              <span>면접관 판정</span>
              <b>{VERDICT[verdict.level].label}</b>
            </div>
          ) : undefined
        }
        cover={
          <>
            {check && (
              <p className={`focus-check ${check.kept ? 'kept' : 'missed'}`}>
                {check.kept ? <Check size={16} /> : null}
                {check.kept ? `지난번에 정한 ${quoteOnce(session.focus!.title)}, 이번엔 지켰어요` : check.seen > 1 ? `지난번에 정한 ${quoteOnce(session.focus!.title)}, ${check.hits === check.seen ? `${check.seen}문항 모두` : `${check.seen}문항 중 ${check.hits}문항에서`} 놓쳤어요` : `지난번에 정한 ${quoteOnce(session.focus!.title)}, 이번엔 아직 못 지켰어요`}
              </p>
            )}
            {moments.length > 0 ? (
              <ul className="moments">
                {moments.map((m) => (
                  <li key={m.key}>{m.text}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">{first.length ? '오늘 잰 값이 출발점이에요. 한 번 더 하면 얼마나 자랐는지 보여 드릴게요.' : '글로 답한 것도 약점 지도에 쌓였어요. 소리 내어 답하면 말버릇과 속도까지 재서 자란 만큼 보여 드려요.'}</p>
            )}
            <XpGauge level={j.level} className="xp--report" />
          </>
        }
      >
        {pages}
      </ReportSheet>
      {sheet === 'insight' && (
        <InfoSheet title="참고한 회사 정보" sub={`${session.target.company} 면접 질문을 만들 때 쓴 내용이에요`} onClose={() => setSheet(null)}>
          <InsightView insight={session.insight} company={session.target.company} />
        </InfoSheet>
      )}
    </div>
  );
}

/** 회사가 찾는 모습: 맨 위에 모습마다 한 칸씩 진하기로 그린 띠, 아래에 모습마다 한 줄 */
const TRAIT_ORDER = { strong: 0, partial: 1, conflict: 2, missing: 3 } as const;
function TraitMap({ traits }: { traits: { trait: string; level: keyof typeof LEVEL_LABEL; comment: string }[] }) {
  const sorted = [...traits].sort((a, b) => TRAIT_ORDER[a.level] - TRAIT_ORDER[b.level]);
  const count = (lv: keyof typeof LEVEL_LABEL) => traits.filter((t) => t.level === lv).length;
  return (
    <div className="rp-traits">
      <div className="rp-trait-band" aria-hidden>
        {sorted.map((t, i) => (
          <span key={t.trait} className={`lv-${t.level}`} style={{ ['--i' as string]: i }} />
        ))}
      </div>
      <p className="rp-trait-sum small">
        {(['strong', 'partial', 'missing', 'conflict'] as const)
          .filter((lv) => count(lv) > 0)
          .map((lv) => (
            <span key={lv} className={`rp-trait-key lv-${lv}`}>
              <i aria-hidden />
              {LEVEL_LABEL[lv]} {count(lv)}
            </span>
          ))}
      </p>
      <ul className="traits">
        {sorted.map((t) => (
          <li key={t.trait}>
            <span className={`badge lv-${t.level}`}>{LEVEL_LABEL[t.level]}</span>
            <div>
              <strong>{t.trait}</strong>
              <p className="small muted">{t.comment}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 군말 횟수 막대 */
function WordBars({ items }: { items: [string, number][] }) {
  const max = Math.max(1, ...items.map(([, c]) => c));
  return (
    <ul className="rp-words">
      {items.map(([w, c], i) => (
        <li key={w} style={{ ['--i' as string]: i }}>
          <span className="rp-word">{w}</span>
          <span className="rp-word-bar">
            <i style={{ width: `${(c / max) * 100}%` }} />
          </span>
          <b>{c}번</b>
        </li>
      ))}
    </ul>
  );
}

/**
 * 결과 화면은 다음 행동으로 끝난다. 위의 "다음 연습에서 이것 하나만"과 같은 순서로 약점을 보여 준다.
 * 목표로 본 면접이면 준비 과제로 담고, 연습 탭 연습이면 그 약점 질문으로 바로 한 번 더 한다.
 */

/** 전체 정리를 기다리는 동안: 면접관 햄스터가 받아 적고, 아래 막대가 천천히 흐른다 */
function SummaryWaiting({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="summary-wait" role="status">
      <span className="summary-wait-coach">
        <Coach pose="note" size={64} />
      </span>
      <div className="summary-wait-body">
        <strong>면접관이 답을 모아 고칠 점을 정리하고 있어요</strong>
        <span className="small muted">1~2분 걸려요. 질문마다 받은 평가는 먼저 볼 수 있어요.</span>
        <span className="summary-wait-bar" aria-hidden>
          <i />
        </span>
      </div>
      <button className="link-btn small" onClick={onCancel}>
        그만두기
      </button>
    </div>
  );
}

/** 제목 안에 이미 따옴표가 있으면 ""~했습니다"로" 처럼 겹치지 않게 그대로 둔다 */
function quoteOnce(title: string): string {
  return /["“”]/.test(title) ? title : `"${title}"`;
}
