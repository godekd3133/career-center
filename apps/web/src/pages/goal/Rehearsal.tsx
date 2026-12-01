/**
 * 면접 전날 30분 연습 (#/goal/<id>/rehearsal).
 * 회사와 질문 훑기 3분 → 질문 5개 답하기 15분 → 결과 보기 5분 → 가장 아쉬운 질문 다시 답하기 7분 → 전후 비교.
 * 답하기는 모의면접 화면, 다시 답하기와 비교는 보고서의 것을 그대로 쓴다. 단계는 면접 기록(session.rehearsal)에 저장해서
 * 중간에 나갔다 와도 이어서 한다.
 */
import { ArrowLeft, Check, ChevronRight, Quote, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  digestProfile,
  withCoverLetter,
  fillerTally,
  latestRehearsal,
  pickRetryAnswer,
  recommendMock,
  REHEARSAL_QUESTION_COUNT,
  REHEARSAL_STEPS,
  rehearsalQuestions,
  retryChanges,
  topFixOf,
  topWeaknesses,
  updateWeaknessMap,
  withJosa,
  cleanCompanySummary,
  goalMismatches,
  type Goal,
  type InterviewSession,
  type RehearsalStep,
} from '@cc/core';
import { api } from '../../lib/api.ts';
import { recentAskedQuestions } from '../../lib/recentQuestions.ts';
import { readWeakness, saveSession, uid, useSettings, writeWeakness } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { go } from '../../lib/router.ts';
import { useBusy } from '../../lib/useBusy.ts';
import { autoPrep, cancelPrep, runPrep, targetOf, usePrep } from '../../lib/goalPrep.ts';
import { prefersTyped, setPrefersTyped } from '../../lib/answerMode.ts';
import { AnswerModePick } from '../../components/AnswerModePick.tsx';
import { ProductList, RecentNewsList } from '../../components/InsightView.tsx';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { Compare, RetryPanel } from '../report/QuestionReport.tsx';
import { PeerEveLine } from '../../components/PeerEveLine.tsx';
import '../../rehearsal.css';

/** 단계 표시. 모의면접 화면 위에도 같은 것을 둔다 */
export function RehearsalSteps({ step }: { step: RehearsalStep }) {
  const at = step === 'done' ? REHEARSAL_STEPS.length : REHEARSAL_STEPS.findIndex((s) => s.key === step);
  return (
    <ol className="rh-steps" aria-label="30분 면접 연습 순서">
      {REHEARSAL_STEPS.map((s, i) => (
        <li key={s.key} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
          <span className="rh-dot">{i < at ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
          <span className="rh-label">{s.label}</span>
          <span className="rh-min">{s.minutes}분</span>
        </li>
      ))}
    </ol>
  );
}

/** 회사 알아보기가 아직이면 이 화면에서 바로 시작하고, 끝나면 그대로 질문 훑기로 넘어간다 (다른 화면으로 보내지 않는다) */
function ResearchFirst({ goal }: { goal: Goal }) {
  const prep = usePrep(goal.id);
  const [settings] = useSettings();
  useEffect(() => {
    if (!prep.step && !prep.error) autoPrep(goal);
  }, [goal.id]);
  if (settings.provider === 'demo')
    return (
      <div className="card">
        <p>이 회사 질문을 고르려면 AI가 필요해요.</p>
        <a className="btn btn--primary" href="#/me/plan">
          AI 연결하기
        </a>
      </div>
    );
  if (prep.error)
    return (
      <div className="card">
        <p>{prep.error}</p>
        <button className="btn btn--primary" onClick={() => void runPrep(goal.id, 'research')}>
          <RotateCcw size={16} /> 다시 알아보기
        </button>
      </div>
    );
  return (
    <div className="card">
      <InlineWaiting text={`${withJosa(goal.company, '이', '가')} 어떤 사람을 찾는지 먼저 알아보고 있어요. 1~2분 걸리고, 끝나면 바로 이어져요.`} onCancel={() => cancelPrep(goal.id)} />
    </div>
  );
}

export function RehearsalPage({ goal }: { goal: Goal }) {
  const j = useJourney();
  // "처음부터 다시"를 누르면 그 전 연습은 건너뛴다
  const [skipId, setSkipId] = useState('');
  const latest = latestRehearsal(j.sessions, goal.id);
  const session = latest && latest.id !== skipId ? latest : null;
  const step: RehearsalStep = session?.rehearsal?.step ?? 'brief';
  const setStep = (s: InterviewSession, next: RehearsalStep, patch: Partial<NonNullable<InterviewSession['rehearsal']>> = {}) =>
    saveSession({ ...s, rehearsal: { ...s.rehearsal, ...patch, step: next } });

  return (
    <div className="page narrow rehearsal">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>{goal.company} 면접 연습</h1>
      <p className="muted">30분이면 끝나요. 단계대로 따라오기만 하면 돼요.</p>
      <RehearsalSteps step={step} />
      {!goal.research ? (
        <ResearchFirst goal={goal} />
      ) : !session || step === 'brief' ? (
        <Brief goal={goal} session={session} onGo={(s) => {
          setStep(s, 'answer');
          go(`interview/${s.id}`);
        }} />
      ) : step === 'answer' ? (
        <div className="card rh-card">
          <h2>질문에 답하던 중이에요</h2>
          <p className="muted">
            {session.answers.length}/{session.questions.length}개 답했어요. 이어서 하면 남은 질문부터 나와요.
          </p>
          <button className="btn btn--primary btn--lg" onClick={() => go(`interview/${session.id}`)}>
            이어서 답하기 <ChevronRight size={18} />
          </button>
          {session.answers.length === 0 && (
            <button className="btn btn--ghost btn--sm" onClick={() => setStep(session, 'brief')}>
              회사와 질문 다시 훑어보기
            </button>
          )}
        </div>
      ) : step === 'result' ? (
        <Result session={session} onNext={(questionId) => setStep(session, 'retry', { retryQuestionId: questionId })} />
      ) : step === 'retry' ? (
        <Retry session={session} onDone={(s) => setStep(s, 'done')} />
      ) : (
        <Done goal={goal} session={session} onAgain={() => setSkipId(session.id)} />
      )}
    </div>
  );
}

/** 1단계: 회사와 나올 질문 훑기. 질문은 들어오자마자 고르기 시작하고, 그동안 회사 정보를 읽는다 */
function Brief({ goal, session, onGo }: { goal: Goal; session: InterviewSession | null; onGo: (s: InterviewSession) => void }) {
  const j = useJourney();
  const [settings] = useSettings();
  const [typed, setTyped] = useState(prefersTyped);
  const { busy, error, run, cancel } = useBusy();
  const insight = goal.research!;

  const make = () =>
    run(async (signal) => {
      // 모의면접 방식 추천을 그대로 쓴다. 토론과 PT는 질문 답하기 연습이 아니라서 1:1로
      const plan = recommendMock(goal, j.sessions);
      const format = plan.format === 'debate' || plan.format === 'pt' ? 'one' : plan.format;
      const target = targetOf(goal, { interviewType: plan.type, questionCount: REHEARSAL_QUESTION_COUNT, format, interviewerStyle: plan.style });
      const weak = topWeaknesses(j.weakness, 3).map((w) => w.label);
      const gaps = (goal.roadmap?.gaps ?? []).filter((g) => g.coverage !== 'covered').map((g) => g.meaning || g.target).slice(0, 8);
      const { questions } = await api.questions(settings.provider, target, insight, withCoverLetter(digestProfile(j.profile), goal), weak, signal, gaps, recentAskedQuestions(goal.id), goalMismatches(goal, { cards: j.cards, resumeText: j.profile.resumeText }));
      if (signal.aborted) return;
      saveSession({
        id: uid(),
        createdAt: new Date().toISOString(),
        provider: settings.provider,
        target,
        insight,
        questions: rehearsalQuestions(questions),
        answers: [],
        status: 'in-progress',
        goalId: goal.id,
        kind: 'goal',
        rehearsal: { step: 'brief' },
      });
    });
  useEffect(() => {
    if (!session) void make();
    // 들어올 때 한 번만
  }, []);

  return (
    <>
      {/* 다른 지원자와 견줘 내일 꺼낼 것 하나 (나누기를 켜고 순위가 있을 때만) */}
      <PeerEveLine goal={goal} />
      <section className="card rh-card">
        <h2>{withJosa(goal.company, '은', '는')} 이런 곳이에요</h2>
        {cleanCompanySummary(insight.companySummary) && <p>{cleanCompanySummary(insight.companySummary)}</p>}
        <RecentNewsList news={insight.recentNews} />
        <ProductList products={insight.products} company={goal.company} />
        {insight.talentTraits.length > 0 && (
          <>
            <h3>이런 사람을 찾아요</h3>
            <ul className="rh-traits">
              {insight.talentTraits.slice(0, 4).map((t) => (
                <li key={t.trait}>
                  <strong>{t.trait}</strong>
                  <span className="muted small">{t.description}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {insight.roleExpectations.length > 0 && (
          <>
            <h3>{goal.role}에게 바라는 것</h3>
            <div className="chips">
              {insight.roleExpectations.slice(0, 5).map((r) => (
                <span key={r} className="chip static">
                  {r}
                </span>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="card rh-card">
        <h2>면접에서 나올 만한 질문 {REHEARSAL_QUESTION_COUNT}개</h2>
        {session ? (
          <ol className="rh-questions">
            {session.questions.map((q) => (
              <li key={q.id}>
                <span>{q.text}</span>
                <span className="muted small">{q.timeLimitSec % 60 === 0 ? `${q.timeLimitSec / 60}분` : `${q.timeLimitSec}초`} 안에</span>
              </li>
            ))}
          </ol>
        ) : busy ? (
          <InlineWaiting text={`${goal.company} 면접관이 물어볼 질문을 고르고 있어요. 위 내용을 읽는 동안 끝나요.`} onCancel={() => cancel()} />
        ) : (
          <>
            {error && <div className="alert">{error}</div>}
            <button className="btn" onClick={make}>
              <RotateCcw size={15} /> 질문 다시 고르기
            </button>
          </>
        )}
        <p className="muted small">1분 자기소개와 지원 동기는 꼭 나오니까 넣어 뒀어요.</p>
      </section>

      <AnswerModePick
        typed={typed}
        onChange={(t) => {
          setTyped(t);
          setPrefersTyped(t);
        }}
      />
      <button className="btn btn--primary btn--lg rh-go" disabled={!session} onClick={() => session && onGo(session)}>
        질문에 답하러 가기 <ChevronRight size={18} />
      </button>
    </>
  );
}

/** 3단계: 결과. 고칠 것 하나와 말버릇 숫자만 */
function Result({ session, onNext }: { session: InterviewSession; onNext: (questionId: string) => void }) {
  const fix = topFixOf(session);
  const tally = fillerTally(session);
  const target = pickRetryAnswer(session);
  const qOf = (id: string) => session.questions.find((q) => q.id === id);
  return (
    <>
      <section className="card rh-card rh-fix">
        <span className="rh-eyebrow">이것 하나만 고쳐 봐요</span>
        {fix ? (
          <>
            {fix.quote && (
              <blockquote className="rh-quote">
                <Quote size={16} aria-hidden />
                <span>{fix.quote}</span>
                {fix.n > 0 && <em className="muted small">{fix.n}번 질문에서 이렇게 말했어요</em>}
              </blockquote>
            )}
            <p className="rh-problem">{fix.problem}</p>
            {fix.rewrite && (
              <p className="rh-rewrite">
                <strong>이렇게 바꿔 말해 보세요</strong>
                <span>{fix.rewrite}</span>
              </p>
            )}
          </>
        ) : (
          <p className="muted">{session.answers.some((a) => a.feedback) ? '크게 걸리는 말 없이 답했어요. 가장 점수가 낮았던 질문으로 한 번 더 다듬어 봐요.' : '답변 평가가 아직 오지 않았어요. 전체 결과에서 다시 정리할 수 있어요.'}</p>
        )}
      </section>

      <section className="card rh-card">
        <span className="rh-eyebrow">말버릇</span>
        {tally ? (
          <>
            <p className="rh-big">
              {tally.total}번<span className="muted small"> 질문 {session.answers.filter((a) => !a.typed).length}개 답하는 동안</span>
            </p>
            {tally.words.length > 0 && (
              <div className="chips">
                {tally.words.slice(0, 4).map((w) => (
                  <span key={w.word} className="chip static">
                    “{w.word}” {w.count}번
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="muted small">글로 답했거나 기기 받아쓰기라 말버릇은 세지 않았어요.</p>
        )}
      </section>

      {target && (
        <div className="rh-next">
          <p className="small">
            다시 답할 질문: <strong>{qOf(target.questionId)?.text ?? target.question.text}</strong>
          </p>
          <button className="btn btn--primary btn--lg" onClick={() => onNext(target.questionId)}>
            이 질문 다시 답하기 <ChevronRight size={18} />
          </button>
        </div>
      )}
      <a className="small rh-report-link" href={`#/report/${session.id}`}>
        전체 결과 보기
      </a>
    </>
  );
}

/** 4단계: 가장 아쉬운 질문 하나를 다시 답한다. 보고서의 다시 답하기를 그대로 쓴다 */
function Retry({ session, onDone }: { session: InterviewSession; onDone: (s: InterviewSession) => void }) {
  const id = session.rehearsal?.retryQuestionId ?? pickRetryAnswer(session)?.questionId;
  const base = session.answers.find((a) => a.questionId === id);
  const fix = topFixOf(session);
  const [open, setOpen] = useState(true);
  if (!base) return <p className="muted">다시 답할 질문을 찾지 못했어요.</p>;
  return (
    <section className="card rh-card">
      <span className="rh-eyebrow">한 번 더</span>
      <h2 className="rh-q">{base.question.text}</h2>
      {fix && fix.questionId === base.questionId && (
        <p className="small rh-remind">
          <strong>기억할 것</strong> {fix.problem}
        </p>
      )}
      {open ? (
        <RetryPanel
          base={base}
          session={session}
          onDone={(rec) => {
            if (!rec) return setOpen(false);
            // 다시 답한 결과도 약점 지도에 넣는다 (보고서에서 다시 답할 때와 같게)
            writeWeakness(updateWeaknessMap(readWeakness(), [rec]));
            onDone({ ...session, answers: [...session.answers, rec] });
          }}
        />
      ) : (
        <button className="btn btn--primary" onClick={() => setOpen(true)}>
          다시 답하기
        </button>
      )}
    </section>
  );
}

/** 끝: 같은 질문 전후 비교 */
function Done({ goal, session, onAgain }: { goal: Goal; session: InterviewSession; onAgain: () => void }) {
  const id = session.rehearsal?.retryQuestionId;
  const tries = session.answers.filter((a) => a.questionId === id);
  const before = tries[0];
  const after = tries[tries.length - 1];
  const changes = before && after && before !== after ? retryChanges(before, after) : [];
  // 나아진 것을 제목으로, 나머지는 아래에
  const head = changes.find((c) => c.better) ?? null;
  const rest = changes.filter((c) => c !== head);
  return (
    <>
      <section className="card rh-card rh-done">
        <span className="rh-eyebrow">오늘 연습 끝</span>
        <h2>{head?.text ?? '같은 질문을 한 번 더 답해 봤어요'}</h2>
        {rest.length > 0 && (
          <ul className="rh-changes">
            {rest.map((c) => (
              <li key={c.text} className={c.better ? 'up' : c.better === false ? 'down' : ''}>
                {c.text}
              </li>
            ))}
          </ul>
        )}
        {before && after && before !== after && <Compare before={before} after={after} />}
        <p className="muted small">내일은 방금 바꾼 대로만 말하면 돼요. 면접 가는 길에 10분만 더 해요. 오늘 답과 견줘 한 줄씩 알려 드릴게요.</p>
      </section>
      <PeerEveLine goal={goal} />
      <div className="row">
        {session.goalId && (
          <button className="btn btn--primary" onClick={() => go(`goal/${session.goalId}`)}>
            목표로 돌아가기
          </button>
        )}
        <a className="btn btn--ghost" href={`#/report/${session.id}`}>
          전체 결과 보기
        </a>
        <button className="btn btn--ghost" onClick={onAgain}>
          처음부터 다시 연습
        </button>
      </div>
    </>
  );
}
