import { ArrowLeft, Check, Mic, RotateCcw, Square, Timer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { analyzeSpeech, aptitudeDrillHref, decideNextOne, deliveryCounts, digestProfile, fillersCount, focusCheck, growthMoments, isDrill, kindOfWeakness, markWritingHabits, nextOneTip, practiceQuestFor, sessionWeaknesses, updateWeaknessMap, weaknessQuestion, writingHabits, type AnswerRecord, type InterviewSession, type NextOne, type SpeechMetrics } from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, readWeakness, saveSession, uid, useProfile, useSettings, writeWeakness } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { toast } from '../lib/celebrate.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, micErrorMessage, type RecorderUpdate } from '../lib/recorder.ts';
import { TypedAnswer, typedRecord } from '../components/TypedAnswer.tsx';
import { transcribeAnswer } from '../lib/voice.ts';
import { InsightView } from '../components/InsightView.tsx';
import { InlineWaiting } from '../components/Waiting.tsx';
import { useBusy } from '../lib/useBusy.ts';
import { Missing } from '../components/Missing.tsx';
import { Character, DEFAULT_AVATAR } from '../components/Character.tsx';
import { useStartPractice } from './Practice.tsx';

const LEVEL_LABEL = { strong: '잘 보여줬어요', partial: '조금 보였어요', missing: '안 보였어요', conflict: '반대로 들려요' } as const;

export function ReportPage({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<InterviewSession | undefined>(() => getSession(sessionId));
  const summarizing = useBusy();
  const [settings] = useSettings();
  const j = useJourney();
  if (!session) return <Missing title="결과를 찾을 수 없어요" detail="기록이 지워졌거나 다른 기기에서 한 연습이에요." href="#/practice" label="연습으로 가기" />;

  const update = (s: InterviewSession) => {
    saveSession(s);
    setSession(s);
  };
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
  // 다음 한 가지: AI 정리가 정한 행동, 없으면 이번에 걸린 약점 중 가장 자주 나온 것. 다음 면접 시작 화면에 다시 보여 준다
  const nextOne: NextOne | null = session.nextOne ?? decideNextOne(session, j.weakness);
  const check = focusCheck(session);
  const moments = growthMoments(session, j.sessions);

  const resummarize = () =>
    summarizing.run(async (signal) => {
      const summary = await api.summary(session.provider, session.target, session.insight, session.answers, settings.coachTone, signal);
      // 기다리는 사이 다른 답을 다시 했을 수 있으니 저장된 최신 기록에 붙인다
      const latest = { ...(getSession(session.id) ?? session), summary };
      update({ ...latest, nextOne: decideNextOne(latest, readWeakness()) ?? undefined });
    });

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
      <h1>
        {session.target.company} {session.target.role}
      </h1>
      <p className="muted small">
        {new Date(session.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 {drill ? '연습했어요' : '본 모의면접이에요'}.
      </p>

      <section className="card report-hero">
        <div className="report-hero-char">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={176} equip={j.equip} happy={moments.length > 0 || !!check?.kept} />
        </div>
        <div className="report-hero-body">
          <div className="eyebrow">
            Lv.{j.level.level} {j.level.stageName}
          </div>
          {check && (
            <p className={`focus-check ${check.kept ? 'kept' : 'missed'}`}>
              {check.kept ? <Check size={16} /> : null}
              {check.kept ? `지난번에 정한 "${session.focus!.title}", 이번엔 지켰어요` : check.seen > 1 ? `지난번에 정한 "${session.focus!.title}", ${check.seen}문항 중 ${check.hits}문항에서 놓쳤어요` : `지난번에 정한 "${session.focus!.title}", 이번엔 아직 못 지켰어요`}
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
          {j.level.toNext > 0 && <p className="muted small">다음 단계까지 {j.level.toNext}점 남았어요</p>}
        </div>
      </section>
      {typedCount > 0 && (
        <p className="muted small">
          {first.length ? `글로 답한 ${typedCount}문항은 말버릇과 시간을 재지 않았어요.` : '글로 답해서 말버릇과 시간은 재지 않았어요. 다음엔 소리 내어 답해 보세요.'}
        </p>
      )}
      {session.provider === 'demo' && <div className="note">AI 없이 본 예전 결과예요. 말하기 기록은 실제로 잰 값이에요.</div>}

      <section className="score-row">
        <div className="score-card big">
          <span>종합</span>
          <strong>{s?.overallScore ?? '-'}</strong>
        </div>
        {first.length > 0 && (
          <>
        <div className="score-card">
            <span>전달력</span>
            <strong>{avg((m) => m.deliveryScore)}</strong>
          </div>
          <div className="score-card">
            <span>말버릇</span>
            <strong>
              {avgOf(wordy, (m) => m.fillerPerMin)}
              {wordy.length > 0 && <small>번/분</small>}
            </strong>
          </div>
          <div className="score-card">
            <span>시간 초과</span>
            <strong>
              {first.filter((a) => a.metrics.timeStatus === 'over').length}
              <small>/{first.length}</small>
            </strong>
          </div>
          <div className="score-card">
            <span>말 끊김</span>
            <strong>{first.reduce((x, a) => x + a.metrics.longPauses, 0)}</strong>
          </div>
          </>
        )}
      </section>

      {nextOne ? (
        <section className="card one-thing">
          <div className="eyebrow">다음 연습에서 이것 하나만</div>
          <h2>{nextOne.title}</h2>
          {nextOne.key ? <span className="chip static">약점 지도: {nextOne.label}</span> : s?.topPriorities[0] && <p className="muted">{s.topPriorities[0]}</p>}
          <p className="muted small">{nextOne.key ? '다음 면접을 시작할 때 다시 보여 드리고, 끝나면 지켰는지 알려 드릴게요.' : '다음 면접을 시작할 때 다시 보여 드릴게요.'}</p>
        </section>
      ) : s ? (
        <section className="card one-thing">
          <div className="eyebrow">다음 연습에서 이것 하나만</div>
          {/* 예전 보고서에는 nextOne이 없어서 첫 우선순위의 첫 문장으로 */}
          <h2>{(s.topPriorities[0] ?? s.headline).split(/(?<=[.!?])\s/)[0]}</h2>
          <p className="muted">{s.headline}</p>
        </section>
      ) : null}
      {s ? (
        <>
          <details className="card">
            <summary>더 자세히 보기</summary>
            {s.topPriorities.length > 1 && (
              <>
                <h3>그다음에 고칠 것</h3>
                <ol className="priorities">
                  {s.topPriorities.slice(1).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ol>
              </>
            )}
            <h3>회사가 찾는 모습을 얼마나 보여줬나요</h3>
            <ul className="traits">
              {s.traitCoverage.map((t) => (
                <li key={t.trait}>
                  <span className={`badge lv-${t.level}`}>{LEVEL_LABEL[t.level]}</span>
                  <div>
                    <strong>{t.trait}</strong>: {t.comment}
                  </div>
                </li>
              ))}
            </ul>
            <h3>말하기 습관</h3>
            <p>{s.deliveryComment}</p>
            {fillerTop.size > 0 && (
              <div className="chips">
                {[...fillerTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w, c]) => (
                  <span key={w} className="chip static">
                    “{w}” {c}번
                  </span>
                ))}
              </div>
            )}
            {typedCount > 0 && (writtenTop.size > 0 || writtenHedges > 0) && (
              <>
                <h4>글에서도 보인 습관</h4>
                <div className="chips">
                  {[...writtenTop.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w, c]) => (
                    <span key={w} className="chip static">
                      “{w}” {c}번
                    </span>
                  ))}
                  {writtenHedges > 0 && <span className="chip static">흐린 말끝 {writtenHedges}번</span>}
                </div>
              </>
            )}
            <h3>다음에 연습할 것</h3>
            <ul>
              {s.nextPracticePlan.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <div className="card">
          <p>아직 전체 정리를 하지 않았어요. 정리하면 다음 연습에서 고칠 점을 모아 드려요.</p>
          {summarizing.error && <div className="alert">{summarizing.error}</div>}
          {summarizing.busy ? (
            <InlineWaiting text="답변을 모아 고칠 점을 정리하고 있어요. 1~2분 걸려요." onCancel={() => summarizing.cancel()} />
          ) : (
            <button className="btn" onClick={resummarize}>
              <RotateCcw size={15} /> {summarizing.error ? '다시 정리하기' : '전체 정리하기'}
            </button>
          )}
        </div>
      )}

      <h2>질문마다 돌아보기</h2>
      {groups.map(({ q, attempts }, i) => (
        <QuestionReport key={q.id} n={i + 1} attempts={attempts} session={session} onUpdate={update} />
      ))}

      {!drill && (
        <details className="card">
          <summary>이번 면접에서 참고한 회사 정보</summary>
          <InsightView insight={session.insight} company={session.target.company} />
        </details>
      )}

      <NextStep session={session} nextOne={nextOne} />
      <div className="row center">
          <button className="btn btn--ghost" onClick={() => window.print()}>
            PDF로 저장
          </button>
      </div>
    </div>
  );
}

/**
 * 결과 화면은 다음 행동으로 끝난다. 위의 "다음 연습에서 이것 하나만"과 같은 순서로 약점을 보여 준다.
 * 목표로 본 면접이면 준비 과제로 담고, 연습 탭 연습이면 그 약점 질문으로 바로 한 번 더 한다.
 */
function NextStep({ session, nextOne }: { session: InterviewSession; nextOne: NextOne | null }) {
  const j = useJourney();
  const startPractice = useStartPractice();
  const [added, setAdded] = useState<string[]>([]);
  const items = sessionWeaknesses(session, j.weakness).slice(0, 3);
  const goalId = session.goalId;
  const has = (key: string) => added.includes(key) || j.quests.some((q) => q.goalId === goalId && q.weaknessKey === key && q.status !== 'dropped');
  const add = (key: string) => {
    if (!goalId) return;
    const p = practiceQuestFor(j.weakness[key]);
    j.setQuests((list) => [...list, { id: uid(), goalId, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
    setAdded((x) => [...x, key]);
    toast('준비 과제로 담았어요', `${session.target.company} 목표에서 이어서 할 수 있어요`);
  };
  const top = items[0];
  const retry = () => {
    if (!top) return;
    const kind = kindOfWeakness(top.key);
    if (kind) return go(aptitudeDrillHref([kind]).replace(/^#\//, ''));
    startPractice([weaknessQuestion(top, j.sessions)], '약점 질문 3분 면접', 'weakness');
  };
  return (
    <div className="next-step card">
      <h2>이제 뭘 하면 좋을까요?</h2>
      {items.length > 0 ? (
        <>
          <p className="muted">{goalId ? '이번 면접에서 보인 약점이에요. 과제로 담아 두면 다음 연습에서 고쳤는지 확인해 드려요.' : '이번 연습에서 보인 약점이에요. 같은 약점을 겨냥한 질문으로 한 번 더 하면 고쳤는지 바로 보여요.'}</p>
          <ul className="next-weak">
            {items.map((w, i) => (
              <li key={w.key}>
                <span>
                  <strong>{w.label}</strong>
                  <span className="muted small">{i === 0 && nextOne?.key === w.key ? `다음 한 가지: ${nextOneTip(w)}` : practiceQuestFor(w).title}</span>
                </span>
                {goalId ? (
                  has(w.key) ? (
                    <span className="done-chip">담았어요</span>
                  ) : (
                    <button className="btn btn--sm" onClick={() => add(w.key)}>
                      과제로 담기
                    </button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">이번엔 눈에 띄는 약점이 없었어요. 같은 질문을 다시 답해 보거나 다음 단계로 넘어가 보세요.</p>
      )}
      <div className="row">
        {goalId ? (
          <button className="btn btn--primary" onClick={() => go(`goal/${goalId}`)}>
            {session.target.company} 준비 이어서 하기
          </button>
        ) : top ? (
          <button className="btn btn--primary" onClick={retry}>
            이 약점 질문으로 한 번 더
          </button>
        ) : null}
        <button className={`btn ${goalId || top ? 'btn--ghost' : 'btn--primary'}`} onClick={() => go('today')}>
          오늘 할 일 보기
        </button>
        {!goalId && (
          <button className="btn btn--ghost" onClick={() => go('me/weakness')}>
            약점 지도 보기
          </button>
        )}
      </div>
    </div>
  );
}

/** 글 답변은 글에서 센 군말과 흐린 말끝만 칠한다 */
function highlightWritten(text: string) {
  return markWritingHabits(text).map((s, i) => (s.kind === 'filler' ? <mark key={i}>{s.text}</mark> : s.kind === 'hedge' ? <mark key={i} className="hedge">{s.text}</mark> : s.text));
}

function WrittenChips({ text }: { text: string }) {
  const h = writingHabits(text);
  return (
    <div className="chips">
      <span className="chip static">글로 답했어요</span>
      <span className={`chip static ${h.fillerTotal >= 2 ? 'warn' : ''}`}>군말 {h.fillerTotal}번</span>
      <span className={`chip static ${h.hedgeCount >= 2 ? 'warn' : ''}`}>흐린 말끝 {h.hedgeCount}번</span>
      <span className={`chip static ${h.hasResult ? '' : 'warn'}`}>{h.hasResult ? '결과 문장 있어요' : '결과 문장 없어요'}</span>
    </div>
  );
}

function highlight(text: string, m: SpeechMetrics) {
  // 말한 그대로 받아 적은 답변만 칠한다. 지시어 "그, 저"는 뒤에 끊김(쉼표, 말줄임)이 있을 때만
  if (m.wordsMeasured === false) return text;
  const words = new Set(m.fillers.map((f) => f.word));
  const isFiller = (tok: string) => {
    const w = tok.replace(/[.,…]+$/, '');
    if (w === '그' || w === '저') return words.has(w) && /[,…]$/.test(tok);
    return words.has(w) || /^(으*음+|어+|아{2,})$/.test(tok);
  };
  return text.split(/(\s+)/).map((tok, i) => (isFiller(tok) ? <mark key={i}>{tok}</mark> : tok));
}

function MetricChips({ m }: { m: SpeechMetrics }) {
  return (
    <div className="chips">
      <span className={`chip static ${m.timeStatus !== 'ok' ? 'warn' : ''}`}>
        <Timer size={13} /> {m.durationSec}초 / {m.timeLimitSec}초{m.timeStatus === 'over' ? ` (+${m.overBySec})` : m.timeStatus === 'too-short' ? ' (짧음)' : ''}
      </span>
      {m.wordsMeasured === false ? (
        <span className="chip static" title="기기 받아쓰기는 '음, 어'와 더듬은 말을 지워서, 말버릇과 되풀이는 세지 않았어요">
          말버릇은 세지 않았어요
        </span>
      ) : (
        <>
          <span className={`chip static ${m.fillerPerMin >= 3 ? 'warn' : ''}`}>말버릇 {m.fillerTotal}번</span>
          <span className={`chip static ${m.repetitions.length ? 'warn' : ''}`}>반복 {m.repetitions.length}</span>
        </>
      )}
      <span className={`chip static ${m.longPauses ? 'warn' : ''}`}>끊김 {m.longPauses}</span>
      <span className={`chip static ${m.paceStatus !== 'ok' ? 'warn' : ''}`}>
        속도 {m.syllablesPerMin}음절/분{m.paceStatus === 'fast' ? ' 빠름' : m.paceStatus === 'slow' ? ' 느림' : ''}
      </span>
      <span className="chip static">전달력 {m.measured === false ? '-' : m.deliveryScore}</span>
    </div>
  );
}

function QuestionReport({ n, attempts, session, onUpdate }: { n: number; attempts: AnswerRecord[]; session: InterviewSession; onUpdate: (s: InterviewSession) => void }) {
  const a = attempts[attempts.length - 1];
  const firstTry = attempts[0];
  const fb = a.feedback;
  const [retrying, setRetrying] = useState(false);
  return (
    <section className="card qreport">
      <div className="q-meta">
        Q{n}
        {a.question.id.includes('-f') && <span className="badge badge--follow">꼬리질문</span>}
        {attempts.length > 1 && <span className="badge badge--ok">{attempts.length}번째 시도</span>}
      </div>
      <h3 className="q-text-sm">{a.question.text}</h3>
      {a.question.basis && <p className="basis small">{a.question.basis}</p>}
      <p className="muted small">의도: {a.question.intent}</p>
      {a.typed ? <WrittenChips text={a.transcript} /> : <MetricChips m={a.metrics} />}
      {attempts.length > 1 && <Compare before={firstTry} after={a} />}
      <blockquote className="transcript">
        {!a.transcript ? <span className="muted">(인식된 답변 없음)</span> : a.typed ? highlightWritten(a.transcript) : highlight(a.rawTranscript.length > a.transcript.length ? a.rawTranscript : a.transcript, a.metrics)}
      </blockquote>
      {!a.typed && a.metrics.notes.length > 0 && (
        <ul className="notes">
          {a.metrics.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {a.feedbackError && <div className="alert">이 답변은 평가하지 못했어요. {a.feedbackError}</div>}
      {fb && (
        <div className="feedback">
          <div className="mini-scores">
            <span>내용 {fb.contentScore}</span>
            {/* 글 답변에는 소리가 없어 전달 점수를 보여 주지 않는다 */}
            {!a.typed && <span>전달 {fb.deliveryScore}</span>}
            <span>적합도 {fb.fitScore}</span>
          </div>
          <p>{fb.summary}</p>
          <div className="star">
            <span className={fb.structure.hasSituation ? 'on' : ''}>상황</span>
            <span className={fb.structure.hasAction ? 'on' : ''}>행동</span>
            <span className={fb.structure.hasResult ? 'on' : ''}>결과</span>
            <span className="muted small">{fb.structure.comment}</span>
          </div>
          {fb.traitFit.length > 0 && (
            <ul className="traits">
              {fb.traitFit.map((t) => (
                <li key={t.trait}>
                  <span className={`badge lv-${t.level}`}>{LEVEL_LABEL[t.level]}</span>
                  <div>
                    <strong>{t.trait}</strong>: {t.comment}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {fb.consistencyIssues.length > 0 && (
            <div className="block warn-block">
              <h4>서류와 다른 부분</h4>
              {fb.consistencyIssues.map((c, i) => (
                <div key={i} className="diff">
                  <div>
                    <b>답변</b> {c.answerSays}
                  </div>
                  <div>
                    <b>서류</b> {c.documentSays}
                  </div>
                  <div className="muted small">{c.risk}</div>
                </div>
              ))}
            </div>
          )}
          {fb.spokenStyle.soundsMemorized && (
            <div className="block warn-block">
              <h4>외운 글처럼 들려요</h4>
              <p>{fb.spokenStyle.comment}</p>
            </div>
          )}
          {fb.awkwardExpressions.length > 0 && (
            <div className="block">
              <h4>표현 다듬기</h4>
              {fb.awkwardExpressions.map((x, i) => (
                <div key={i} className="rewrite">
                  <del>{x.original}</del>
                  <ins>{x.suggestion}</ins>
                  <span className="muted small">{x.reason}</span>
                </div>
              ))}
            </div>
          )}
          <div className="grid2">
            <div>
              <h4>잘한 점</h4>
              <ul>
                {fb.strengths.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4>보강할 점</h4>
              <ol>
                {fb.improvements.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            </div>
          </div>
          {fb.interviewerNote && (
            <div className="memo">
              <div className="memo-head">면접관 메모</div>
              <p className="memo-line">“{fb.interviewerNote.impression}”</p>
              <div className="small">
                <span className="memo-tag good">좋았던 점</span> {fb.interviewerNote.liked}
              </div>
              {fb.interviewerNote.concern && (
                <div className="small">
                  <span className="memo-tag ask">더 듣고 싶은 점</span> {fb.interviewerNote.concern}
                </div>
              )}
            </div>
          )}
          <details>
            <summary>내 말투 그대로 다듬어 보기</summary>
            <p className="muted small">내가 쓴 말은 살리고 순서만 바꿨어요. 외우지 말고 흐름만 기억해 주세요.</p>
            <p className="improved">{fb.improvedAnswer}</p>
          </details>
        </div>
      )}
      {retrying ? (
        <RetryPanel
          base={a}
          session={session}
          onDone={(rec) => {
            setRetrying(false);
            if (rec) {
              // 다시 답한 결과도 약점 지도에 반영해 고친 만큼 줄어들게 한다
              writeWeakness(updateWeaknessMap(readWeakness(), [rec]));
              onUpdate({ ...session, answers: [...session.answers, rec] });
            }
          }}
        />
      ) : (
        <button className="btn btn--sm" onClick={() => setRetrying(true)}>
          <RotateCcw size={15} /> 이 질문 다시 답하기
        </button>
      )}
    </section>
  );
}

function Compare({ before, after }: { before: AnswerRecord; after: AnswerRecord }) {
  // 둘 다 말로 답했을 때만 말하기 지표를 견주고, 둘 다 글로 답했으면 글에서도 보이는 습관을 견준다
  const spoken = !before.typed && !after.typed;
  const rows: [string, number | string, number | string, boolean | null][] = spoken
    ? [
        ...(deliveryCounts(before) && deliveryCounts(after) ? [['전달력', before.metrics.deliveryScore, after.metrics.deliveryScore, true] as [string, number, number, boolean]] : []),
        // 말버릇은 둘 다 말한 그대로 받아 적었을 때만 견준다
        ...(fillersCount(before) && fillersCount(after) ? [['말버릇', before.metrics.fillerTotal, after.metrics.fillerTotal, false] as [string, number, number, boolean]] : []),
        ['끊김', before.metrics.longPauses, after.metrics.longPauses, false],
        // 짧다고 좋은 답은 아니라서 좋고 나쁨을 표시하지 않는다
        ['걸린 시간', before.metrics.durationSec, after.metrics.durationSec, null],
      ]
    : [];
  if (before.typed && after.typed) {
    const b = writingHabits(before.transcript);
    const a = writingHabits(after.transcript);
    rows.push(['군말', b.fillerTotal, a.fillerTotal, false], ['흐린 말끝', b.hedgeCount, a.hedgeCount, false]);
    const result = (h: typeof a) => (h.hasResult ? '있어요' : '없어요');
    rows.push(['결과 문장', result(b), result(a), b.hasResult === a.hasResult ? null : a.hasResult]);
  }
  if (before.feedback && after.feedback) rows.push(['내용', before.feedback.contentScore, after.feedback.contentScore, true]);
  if (!rows.length) return null;
  return (
    <table className="compare">
      <thead>
        <tr>
          <th />
          <th>첫 시도</th>
          <th>방금</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, b, a, higherBetter]) => {
          // 결과 문장처럼 글자로 견주는 줄은 생겼으면 나아진 것으로 본다
          const better = typeof higherBetter !== 'boolean' ? false : typeof a === 'string' || typeof b === 'string' ? higherBetter : higherBetter ? a > b : a < b;
          return (
            <tr key={label}>
              <td>{label}</td>
              <td>{b}</td>
              <td className={a === b ? '' : better ? 'up' : 'down'}>{a}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function RetryPanel({ base, session, onDone }: { base: AnswerRecord; session: InterviewSession; onDone: (r: AnswerRecord | null) => void }) {
  const [profile] = useProfile();
  const [settings] = useSettings();
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [state, setState] = useState<'idle' | 'rec' | 'typing' | 'eval'>('idle');
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  // 패널을 닫거나 화면을 떠나면 마이크와 음성 인식을 끈다
  useEffect(() => () => rec.current?.cancel(), []);

  const start = async () => {
    const r = new AnswerRecorder(setLive, setErr);
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch (e) {
      // 마이크를 쓸 수 없으면 글로 다시 답한다
      rec.current = null;
      setErr(`${micErrorMessage(e)} 지금은 글로 답해 주세요.`);
      setState('typing');
    }
  };
  const finishRecord = async (record: AnswerRecord) => {
    setState('eval');
    try {
      record.feedback = await api.evaluate({ provider: session.provider, target: session.target, insight: session.insight, question: base.question, transcript: record.transcript, metrics: record.metrics, profileDigest: digestProfile(profile), tone: settings.coachTone, typed: record.typed });
    } catch (e) {
      record.feedbackError = (e as Error).message;
    }
    onDone(record);
  };
  const stop = async () => {
    if (!rec.current) return;
    setState('eval');
    const r = await rec.current.stop();
    const server = await transcribeAnswer(r.audio);
    const transcript = (server?.text || r.transcript).trim();
    const rawTranscript = server?.text || r.rawTranscript;
    const segments = server?.segments.length ? server.segments : r.segments;
    const pauses = server?.segments.length ? server.pauses : r.pauses;
    const metrics = analyzeSpeech({ transcript, rawTranscript, durationMs: r.durationMs, timeLimitSec: base.question.timeLimitSec, pauses, segments, verbatim: !!server?.text });
    // 처음엔 글로 답했어도 이번엔 말로 답했으니 typed를 지운다
    const record: AnswerRecord = { ...base, transcript, rawTranscript, segments, pauses, durationMs: r.durationMs, metrics, typed: undefined, feedback: undefined, feedbackError: undefined };
    try {
      record.feedback = await api.evaluate({ provider: session.provider, target: session.target, insight: session.insight, question: base.question, transcript, metrics, profileDigest: digestProfile(profile), tone: settings.coachTone });
      // 다시 답하기에서는 꼬리질문을 추가하지 않는다
    } catch (e) {
      record.feedbackError = (e as Error).message;
    }
    onDone(record);
  };

  return (
    <div className="retry">
      {state === 'idle' && (
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={start}>
            <Mic size={15} /> 다시 답하기
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setState('typing')}>
            글로 다시 답하기
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => onDone(null)}>
            취소
          </button>
        </div>
      )}
      {state === 'rec' && (
        <>
          <p className="live-transcript small">
            {live?.transcript} <span className="interim">{live?.interim}</span>
          </p>
          <button className="btn btn--sm" onClick={stop}>
            <Square size={13} fill="currentColor" /> 끝내기 ({Math.floor((live?.elapsedMs ?? 0) / 1000)}초 / {base.question.timeLimitSec}초)
          </button>
        </>
      )}
      {state === 'typing' && (
        <TypedAnswer compact onSubmit={(text, ms) => void finishRecord({ ...typedRecord(base.question, text, ms), questionId: base.questionId })} onVoice={start} />
      )}
      {state === 'eval' && <p className="muted small">답변을 살펴보고 있어요</p>}
      {err && <div className="alert">{err}</div>}
    </div>
  );
}
