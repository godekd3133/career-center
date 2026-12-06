import { BookOpen, Mic, RotateCcw, Scissors, Square, Timer, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { aiQuestionKind, AI_KIND_LABEL, PROBE_LABEL, answerDiff, cutSavedSec, diffWorthShowing, formatElapsed, localDay, meaningfulScoreChange, needsCut, deliveryCounts, fillersCount, markWritingHabits, retractFeedback, RETRY_WINDOW_MS, splitChecks, starSignals, updateWeaknessMap, writingHabits, type AnswerRecord, type InterviewSession, type SpeechMetrics, type AnswerDiff } from '@cc/core';
import { SKIPPED_MESSAGE, skippedOf, type EvaluatedFeedback } from '../../lib/api.ts';
import { attemptOf, evaluateArgs, evaluateWithRetry, forWeakness, sameAnswer, settleLateWeakness } from '../../lib/answerEval.ts';
import { saveAnswerAudio } from '../../lib/answerAudio.ts';
import { answerKeyterms } from '../../lib/keyterms.ts';
import { AnswerPlayback, AnswerTimeline, hasTimeline, useAnswerAudio } from './AnswerTimeline.tsx';
import { readWeakness, useProfile, useSessions, useSettings, writeWeakness } from '../../lib/store.ts';
import { AnswerRecorder, micErrorMessage, unlockAudio, type RecorderUpdate } from '../../lib/recorder.ts';
import { TypedAnswer, typedRecord } from '../../components/TypedAnswer.tsx';
import { measureAnswer } from '../../lib/measure.ts';
import { RetryCompare } from '../../components/RetryCompare.tsx';
import { RecallChip } from '../../components/RecallChip.tsx';
import { VoiceCard } from '../../components/VoiceCard.tsx';
import { NervousLine } from './NervousLine.tsx';
import { RetryGoal } from '../../components/RetryGoal.tsx';
import { answerBaseline, answerCut, pastVoices, replayLabel } from '@cc/core';
import { readAnswerPrefs } from '../../lib/answerPrefs.ts';
import { PendingAnswerNote } from '../../components/PendingAnswer.tsx';
import { CameraCard } from '../../components/CameraCard.tsx';
import '../../answer-diff.css';
import '../../answerCut.css';
import '../../evalCheck.css';

export const LEVEL_LABEL = { strong: '잘 보여줬어요', partial: '조금 보였어요', missing: '안 보였어요', conflict: '반대로 들려요' } as const;

function highlightWritten(text: string) {
  return markWritingHabits(text).map((s, i) => (s.kind === 'filler' ? <mark key={i}>{s.text}</mark> : s.kind === 'hedge' ? <mark key={i} className="hedge">{s.text}</mark> : s.text));
}

function WrittenChips({ text, story = true }: { text: string; story?: boolean }) {
  const h = writingHabits(text);
  return (
    <div className="chips">
      <span className="chip static">글로 답했어요</span>
      <span className={`chip static ${h.fillerTotal >= 2 ? 'warn' : ''}`}>군말 {h.fillerTotal}번</span>
      <span className={`chip static ${h.hedgeCount >= 2 ? 'warn' : ''}`}>흐린 말끝 {h.hedgeCount}번</span>
      {/* 기술 질문은 경험 이야기가 아니라 결과 문장을 보지 않는다 */}
      {story && <span className={`chip static ${h.hasResult ? '' : 'warn'}`}>{h.hasResult ? '결과 문장 있어요' : '결과 문장 없어요'}</span>}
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
      {m.fluencyExempt ? (
        <span className="chip static">말 막힘과 되풀이는 빼고 봤어요</span>
      ) : m.wordsMeasured === false && m.lang !== 'en' ? (
        <span className="chip static" title="기기 받아쓰기는 '음, 어'와 더듬은 말을 지워서, 말버릇과 되풀이는 세지 않았어요">
          말버릇은 세지 않았어요
        </span>
      ) : (
        <>
          <span className={`chip static ${m.fillerPerMin >= 3 ? 'warn' : ''}`}>말버릇 {m.fillerTotal}번</span>
          <span className={`chip static ${m.repetitions.length ? 'warn' : ''}`}>반복 {m.repetitions.length}</span>
        </>
      )}
      {!m.fluencyExempt && <span className={`chip static ${m.longPauses ? 'warn' : ''}`}>끊김 {m.longPauses}</span>}
      <span className={`chip static ${m.paceStatus !== 'ok' ? 'warn' : ''}`}>
        속도 {m.lang === 'en' ? `${m.wordsPerMin ?? m.syllablesPerMin}단어/분` : `${m.syllablesPerMin}음절/분`}{m.paceStatus === 'fast' ? ' 빠름' : m.paceStatus === 'slow' ? ' 느림' : ''}
      </span>
      <span className="chip static">전달력 {m.measured === false ? '-' : m.deliveryScore}</span>
    </div>
  );
}

/**
 * 답 길이와 자를 곳: 권장 시간을 넘긴 답이면 몇 분 썼는지와, 답에서 그대로 옮긴 "없어도 되는 부분"을 보여 준다.
 * 자를 곳은 AI가 고르고 서버가 답에 실제로 있는 말인지 확인했다
 */
function LengthCut({ a }: { a: AnswerRecord }) {
  if (!needsCut(a)) return null;
  const cut = a.feedback?.cut ?? [];
  const m = a.metrics;
  const saved = cutSavedSec(a.transcript, cut.map((c) => c.quote), m.durationSec);
  return (
    <div className="length-cut">
      <p className="length-cut-head">
        <Timer size={15} aria-hidden /> {formatElapsed(m.durationSec * 1000)} 동안 말했어요. 이 질문은 {formatElapsed(m.timeLimitSec * 1000)} 안에 끝내면 좋아요.
      </p>
      {cut.length > 0 ? (
        <>
          <p className="small muted">아래는 없어도 되는 부분이에요. 면접관이 궁금하면 되물어요.</p>
          <ul className="length-cut-list">
            {cut.map((c) => (
              <li key={c.quote}>
                <Scissors size={14} aria-hidden />
                <span>
                  <del>{c.quote}</del>
                  {c.why && <span className="small muted">{c.why}</span>}
                </span>
              </li>
            ))}
          </ul>
          {saved >= 5 && <p className="small">이 부분을 빼면 {formatElapsed(saved * 1000)}쯤 줄어요.</p>}
        </>
      ) : (
        a.feedback && <p className="small muted">한 일 앞에 깐 배경이나 조직 설명이 길었다면 그 부분부터 줄여 보세요.</p>
      )}
    </div>
  );
}

/**
 * 같은 날 곧바로(30분 안에) 다시 답한 것인지. 이때 점수가 조금 오르내린 건 말하는 힘이 바뀐 게 아니라서 따로 표시한다.
 * 답한 시각이 없는 예전 기록은 면접 시작 시각으로 본다
 */
export function quickRetry(before: AnswerRecord, after: AnswerRecord, startedAt: string): boolean {
  const b = before.answeredAt ?? startedAt;
  const a = after.answeredAt;
  if (!a) return false;
  const gap = Date.parse(a) - Date.parse(b);
  return gap >= 0 && gap <= RETRY_WINDOW_MS && localDay(a) === localDay(b);
}

/** 경험을 묻는 질문인지 (상황, 맡은 일, 한 일, 결과로 답하면 좋은 질문) */
const isExperienceQuestion = (a: AnswerRecord) => {
  const kind = (a.feedback as EvaluatedFeedback | undefined)?.rubricKind;
  if (kind) return kind === 'star';
  return !['intro', 'motivation', 'culture', 'technical', 'situation'].includes(a.question.category);
};

/** 상황 판단 채점표로 매긴 답인지 (임원면접 사업 질문, PT 주제와 그 꼬리질문) */
const isSituationAnswer = (a: AnswerRecord) => {
  const kind = (a.feedback as EvaluatedFeedback | undefined)?.rubricKind;
  return kind ? kind === 'situation' : a.question.category === 'situation';
};

const STAR_LABEL = { situation: '상황', task: '맡은 일', action: '내가 한 일', result: '결과' } as const;

/** 경험 질문에 빠진 칸을 부드럽게 알려 준다. 낱말로만 가늠해서 점수에는 넣지 않는다 */
function StarHint({ a }: { a: AnswerRecord }) {
  if (!a.transcript.trim() || !isExperienceQuestion(a) || skippedOf(a.feedback)) return null;
  const { missing } = starSignals(a.transcript);
  if (!missing.length || missing.length === 4) return null;
  return <p className="star-hint small">다음엔 {missing.map((k) => STAR_LABEL[k]).join(', ')}도 한 문장씩 넣어 보세요. 듣는 사람이 장면을 더 쉽게 그려요.</p>;
}

/** hideDocChecks: 서류와 다른 부분과 외운 말투를 결과 화면 위(DocMismatch)에서 따로 보여 줄 때 카드에서는 뺀다 */
export function QuestionReport({ n, attempts, session, onUpdate, earlier = null, hideDocChecks = false }: { n: number; attempts: AnswerRecord[]; session: InterviewSession; onUpdate: (s: InterviewSession) => void; earlier?: { answer: AnswerRecord; at: string } | null; hideDocChecks?: boolean }) {
  const a = attempts[attempts.length - 1];
  const firstTry = attempts[0];
  const fb = a.feedback;
  // 위로 모은 것은 첫 시도의 평가라, 다시 답한 답의 평가는 카드에 그대로 둔다
  const hideChecks = hideDocChecks && attempts.length === 1;
  const [retrying, setRetrying] = useState(false);
  const [profile] = useProfile();
  const [settings] = useSettings();
  // 긴장 신호와 떨림을 평소(지난 연습) 답과 견줄 때 쓴다
  const [allSessions] = useSessions();
  // 평가하지 못한 답을 다시 평가하기
  const [reEvaluating, setReEvaluating] = useState(false);
  const [reEvalError, setReEvalError] = useState('');
  const reEvaluate = async () => {
    setReEvaluating(true);
    setReEvalError('');
    try {
      const fb = await evaluateWithRetry(evaluateArgs(session, a, { profile, tone: settings.coachTone }));
      const answers = session.answers.map((x) => (sameAnswer(x, a) ? { ...x, feedback: fb, feedbackError: undefined } : x));
      const done = answers.find((x) => sameAnswer(x, a));
      onUpdate(done ? settleLateWeakness({ ...session, answers }, done) : { ...session, answers });
    } catch (e) {
      setReEvalError((e as Error).message);
    } finally {
      setReEvaluating(false);
    }
  };
  // 이 기기에 남은 녹음으로 다시 듣기. 끊김 표시를 누르면 그 자리부터
  const audioUrl = useAnswerAudio(session.id, a.questionId, attempts.length - 1);
  const audioRef = useRef<HTMLAudioElement>(null);
  const seek = (ms: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, ms / 1000 - 0.5);
    void el.play().catch(() => undefined);
  };
  const quick = attempts.length > 1 && quickRetry(attempts[attempts.length - 2], a, session.createdAt);
  const skippedKind = skippedOf(fb);
  // 확신 없는 기술 판단은 "확인해 볼 것"으로 따로 모은다. 고칠 것과 섞지 않는다
  const split = fb ? splitChecks(fb.improvements) : { fixes: [], checks: [] };
  const disputed = !!a.feedbackDisputed;
  /** "이 평가 틀렸어요": 평가를 접고, 이 평가에서 나온 약점을 약점 지도에서 거둔다. 되돌리면 다시 넣는다 */
  const dispute = (on: boolean) => {
    const next: AnswerRecord = { ...a, feedbackDisputed: on ? new Date().toISOString() : undefined };
    writeWeakness(on ? retractFeedback(readWeakness(), next) : updateWeaknessMap(readWeakness(), [next]));
    onUpdate({ ...session, answers: session.answers.map((x) => (x === a ? next : x)) });
  };
  return (
    <section className="card qreport">
      <div className="q-meta">
        Q{n}
        {a.question.id.includes('-f') && <span className="badge badge--follow">{a.question.followUp?.probe ? `꼬리질문: ${PROBE_LABEL[a.question.followUp.probe]}` : '꼬리질문'}</span>}
        {session.target.format === 'ai' && <span className="badge badge--rec">{AI_KIND_LABEL[aiQuestionKind(a.question)]}</span>}
        {attempts.length > 1 && <span className="badge badge--ok">{quick ? '바로 다시 답함' : `${attempts.length}번째 시도`}</span>}
        {/* 질문 듣기만 하기로 답했으면 다시 들은 횟수를 짧게 */}
        {firstTry.listenOnly && <span className="muted small"> {replayLabel(firstTry.replays) ?? '질문을 듣기만 하고 답했어요'}</span>}
      </div>
      <h3 className="q-text-sm">{a.question.text}</h3>
      {a.question.basis && <p className="basis small">{a.question.basis}</p>}
      <p className="muted small">의도: {a.question.intent}</p>
      {a.typed ? <WrittenChips text={a.transcript} story={a.question.category !== 'technical' && !isSituationAnswer(a)} /> : <MetricChips m={a.metrics} />}
      <LengthCut a={a} />
      {attempts.length > 1 && <Compare before={firstTry} after={a} caption={quick ? '바로 다시 답한 답이라 점수가 조금 오르내린 건 칠하지 않았어요' : undefined} />}
      {/* 다시 답할 때 짚은 "이번에 넣을 것"을 넣었는지 */}
      {attempts.length > 1 && <RetryGoal base={attempts[attempts.length - 2]} session={session} said={a.transcript} final />}
      {/* 다른 날 같은 질문에 답했으면(오늘의 3분 면접이 다시 물은 질문) 그때 답과 견준다 */}
      {attempts.length === 1 && earlier && (
        <RetryCompare before={earlier.answer} after={a} labels={['지난번', '이번']} caption={`${new Date(earlier.at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}에 같은 질문에 답한 것과 비교했어요`} />
      )}
      {/* 같은 질문이나 같은 경험 카드에 대해 예전에 한 말. 바로 위에서 같은 질문의 지난 답과 견주고 있으면 되풀이하지 않는다 */}
      {!earlier && <RecallChip screen="report" ctx={{ screen: 'report', sessionId: session.id, answer: firstTry }} />}
      {audioUrl && !a.typed && <AnswerPlayback url={audioUrl} audioRef={audioRef} />}
      {a.transcript && hasTimeline(a) ? (
        <AnswerTimeline a={a} onSeek={audioUrl ? seek : undefined} />
      ) : (
        <blockquote className="transcript">
          {!a.transcript ? <span className="muted">(인식된 답변 없음)</span> : a.typed ? highlightWritten(a.transcript) : highlight(a.rawTranscript.length > a.transcript.length ? a.rawTranscript : a.transcript, a.metrics)}
        </blockquote>
      )}
      <StarHint a={a} />
      {!a.typed && a.metrics.notes.length > 0 && (
        <ul className="notes">
          {a.metrics.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {/* 평소 답과 견줘 말속도, 군말, 떨림, 목소리 높이 중 둘 넘게 겹치면 긴장한 것 같다고 한 줄 */}
      {!a.typed && <NervousLine a={a} baseline={answerBaseline(allSessions, session, a)} />}
      {/* 목소리 높낮이, 크기, 쉼을 숫자로 바꾼 것. 3초 넘게 말로 답한 답에만 있다. 떨림은 지난 연습과 견준다 */}
      {!a.typed && a.metrics.voice && <VoiceCard v={a.metrics.voice} past={pastVoices(allSessions, session)} />}
      {/* 연결이 끊긴 동안 한 답: 기다리는 중이면 "지금 다시 해 보기" */}
      <PendingAnswerNote a={a} session={session} />
      {/* 카메라를 켜고 답한 답의 시선과 표정 (화상면접 연습) */}
      {!a.typed && a.metrics.camera && <CameraCard c={a.metrics.camera} />}
      {a.feedbackError && !fb && !a.offlinePending && (
        <div className="alert">
          이 답변은 평가하지 못했어요. {reEvalError || a.feedbackError}
          <div>
            <button className="btn btn--sm re-eval" disabled={reEvaluating} onClick={() => void reEvaluate()}>
              <RotateCcw size={14} /> {reEvaluating ? '평가하고 있어요' : '다시 평가하기'}
            </button>
          </div>
        </div>
      )}
      {skippedKind && <div className="note">{SKIPPED_MESSAGE[skippedKind]}</div>}
      {fb && disputed && (
        <div className="dispute-note">
          <p className="small">
            <strong>틀렸다고 표시했어요.</strong> 이 평가는 접어 두고, 다음 연습 약점에 넣지 않아요.
          </p>
          <button className="link-btn small" onClick={() => dispute(false)}>
            <Undo2 size={14} /> 되돌리기
          </button>
        </div>
      )}
      {fb && !disputed && !skippedKind && (
        <div className="feedback">
          <div className="mini-scores">
            <span>내용 {fb.contentScore}</span>
            {/* 글 답변에는 소리가 없어 전달 점수를 보여 주지 않는다 */}
            {!a.typed && <span>전달 {fb.deliveryScore}</span>}
            <span>적합도 {fb.fitScore}</span>
          </div>
          <p>{fb.summary}</p>
          {split.fixes[0] && (
            <p className="fb-top">
              <strong>먼저 고칠 것</strong> {split.fixes[0]}
            </p>
          )}
          {split.checks.length > 0 && (
            <div className="check-list">
              <h4>
                <BookOpen size={15} aria-hidden /> 확인해 볼 것
              </h4>
              <p className="muted small">면접관도 확신하지 못한 내용이라 맞다, 틀리다를 매기지 않았어요. 점수도 깎지 않았어요.</p>
              <ul>
                {split.checks.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <details className="fb-more">
          <summary>이 답변 평가 더 보기</summary>
          <div className="star">
            {isSituationAnswer(a) && fb.contentRubric ? (
              <>
                {/* 상황 판단 질문은 겪은 일을 묻지 않아 상황, 행동, 결과 대신 판단 이유, 우선순위, 위험과 대안을 짚는다 (서버 RUBRIC.situation) */}
                <span className={fb.contentRubric.reasoning >= 2 ? 'on' : ''}>판단 이유</span>
                <span className={fb.contentRubric.myPart >= 2 ? 'on' : ''}>우선순위</span>
                <span className={fb.contentRubric.result >= 2 ? 'on' : ''}>위험과 대안</span>
              </>
            ) : (
              <>
                <span className={fb.structure.hasSituation ? 'on' : ''}>상황</span>
                <span className={fb.structure.hasAction ? 'on' : ''}>행동</span>
                <span className={fb.structure.hasResult ? 'on' : ''}>결과</span>
              </>
            )}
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
          {!hideChecks && fb.consistencyIssues.length > 0 && (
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
          {!hideChecks && fb.spokenStyle.soundsMemorized && (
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
              <h4>더 채우면 좋은 점</h4>
              <ol>
                {split.fixes.map((x) => (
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
          </details>
          <button className="link-btn small dispute-btn" onClick={() => dispute(true)}>
            이 평가 틀렸어요
          </button>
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
              writeWeakness(updateWeaknessMap(readWeakness(), [forWeakness(rec)]));
              onUpdate({ ...session, answers: [...session.answers, rec] });
            }
          }}
        />
      ) : (
        <button className="btn btn--sm" onClick={() => setRetrying(true)}>
          <RotateCcw size={15} /> {skippedKind ? '다시 답하기' : '이 질문 다시 답하기'}
        </button>
      )}
    </section>
  );
}

export function Compare({ before, after, labels = ['첫 시도', '방금'], caption }: { before: AnswerRecord; after: AnswerRecord; labels?: [string, string]; caption?: string }) {
  // 둘 다 말로 답했을 때만 말하기 지표를 견주고, 둘 다 글로 답했으면 글에서도 보이는 습관을 견준다
  const spoken = !before.typed && !after.typed;
  const rows: [string, number | string, number | string, boolean | null][] = spoken
    ? [
        ...(deliveryCounts(before) && deliveryCounts(after) ? [['전달력', before.metrics.deliveryScore, after.metrics.deliveryScore, true] as [string, number, number, boolean]] : []),
        // 말버릇은 둘 다 말한 그대로 받아 적었을 때만 견준다
        ...(fillersCount(before) && fillersCount(after) ? [['말버릇', before.metrics.fillerTotal, after.metrics.fillerTotal, false] as [string, number, number, boolean]] : []),
        // 말 막힘과 되풀이를 빼고 잰 답은 끊김을 세지 않아 견주지 않는다
        ...(before.metrics.fluencyExempt || after.metrics.fluencyExempt ? [] : [['끊김', before.metrics.longPauses, after.metrics.longPauses, false] as [string, number, number, boolean]]),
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
  // 내용 점수는 같은 답도 조금씩 달라져서, 8점 아래 차이는 좋아졌다, 나빠졌다로 칠하지 않는다
  if (before.feedback && after.feedback && !skippedOf(before.feedback) && !skippedOf(after.feedback))
    rows.push(['내용', before.feedback.contentScore, after.feedback.contentScore, meaningfulScoreChange(before.feedback.contentScore, after.feedback.contentScore) === null ? null : true]);
  const diff = before.transcript && after.transcript ? answerDiff(before.transcript, after.transcript) : null;
  const showDiff = !!diff && diffWorthShowing(diff);
  if (!rows.length && !showDiff) return null;
  return (
    <>
      {caption && <p className="small muted compare-caption">{caption}</p>}
      {rows.length > 0 && (
        <table className="compare">
          <thead>
            <tr>
              <th />
              <th>{labels[0]}</th>
              <th>{labels[1]}</th>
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
                  {/* 걸린 시간처럼 좋고 나쁨을 정하지 않은 줄은 칠하지 않는다 */}
                  <td className={a === b || higherBetter === null ? '' : better ? 'up' : 'down'}>{a}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {showDiff && <AnswerChanges diff={diff} />}
    </>
  );
}

/** 첫 시도에서 방금 답으로 바뀐 말. 넣은 말은 칠하고 뺀 말은 줄을 긋는다 */
function AnswerChanges({ diff }: { diff: AnswerDiff }) {
  return (
    <details className="answer-diff">
      <summary>
        바뀐 말 보기 <span className="muted small">새로 넣은 말 {diff.added}개, 뺀 말 {diff.removed}개</span>
      </summary>
      <p className="answer-diff-text">
        {diff.parts.map((p, i) =>
          p.kind === 'added' ? (
            <ins key={i}>{p.text}</ins>
          ) : p.kind === 'removed' ? (
            <del key={i}>{p.text}</del>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </p>
    </details>
  );
}

export function RetryPanel({ base, session, onDone }: { base: AnswerRecord; session: InterviewSession; onDone: (r: AnswerRecord | null) => void }) {
  const [profile] = useProfile();
  const [settings] = useSettings();
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [state, setState] = useState<'idle' | 'rec' | 'typing' | 'eval'>(import.meta.env.VITE_CC_DEMO ? 'typing' : 'idle');
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  // 패널을 닫거나 화면을 떠나면 마이크와 음성 인식을 끈다
  useEffect(() => () => rec.current?.cancel(), []);

  const start = async () => {
    unlockAudio();
    // 답 시간 설정(보통 1.5배, 넉넉히 2배, 끄기)을 면접 화면과 같이 따른다
    const cut = answerCut({ limitSec: base.question.timeLimitSec, mode: readAnswerPrefs().answerTime });
    const r = new AnswerRecorder(setLive, setErr, undefined, cut.maxMs ? { maxMs: cut.maxMs, onLimit: () => void stop() } : {});
    r.language = session.target.language ?? 'ko';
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
  // 면접 중 평가와 같은 맥락으로 평가한다 (꼬리질문이면 앞 질문과 답, 남은 질문, 앞 답들, 받아쓰기 조각). 같은 질문의 앞 답은 "되풀이한 말"로 세지 않게 뺀다
  const evaluateRetry = async (record: AnswerRecord) => {
    const others = { ...session, answers: session.answers.filter((x) => x.questionId !== base.questionId) };
    try {
      record.feedback = await evaluateWithRetry(evaluateArgs(others, { ...record, question: base.question }, { profile, tone: settings.coachTone }));
    } catch (e) {
      record.feedbackError = (e as Error).message;
    }
  };
  const finishRecord = async (record: AnswerRecord) => {
    setState('eval');
    await evaluateRetry(record);
    onDone(record);
  };
  const stop = async () => {
    if (!rec.current) return;
    setState('eval');
    const cur = rec.current;
    rec.current = null;
    const r = await cur.stop();
    const { transcript, rawTranscript, segments, pauses, metrics, filledPauses } = await measureAnswer(r, base.question.timeLimitSec, '', { lang: session.target.language, keyterms: answerKeyterms(session.target, profile), fluencyExempt: readAnswerPrefs().fluencyExempt });
    // 처음엔 글로 답했어도 이번엔 말로 답했으니 typed를 지운다
    const record: AnswerRecord = { ...base, transcript, rawTranscript, segments, pauses, durationMs: r.durationMs, metrics, typed: undefined, feedback: undefined, feedbackError: undefined, feedbackDisputed: undefined, filledPauses: filledPauses?.length ? filledPauses : undefined, answeredAt: new Date().toISOString() };
    void saveAnswerAudio(session.id, base.questionId, attemptOf(session, base.questionId), r.audio, { durationMs: r.durationMs });
    // 다시 답하기에서는 꼬리질문을 추가하지 않는다
    await evaluateRetry(record);
    onDone(record);
  };

  return (
    <div className="retry">
      {/* 이번에 넣을 것: 다듬은 답에서 첫 답에 없던 문장. 말하는 동안 넣은 것을 칠한다 */}
      <RetryGoal base={base} session={session} said={state === 'rec' ? `${live?.transcript ?? ''} ${live?.interim ?? ''}` : undefined} />
      {state === 'idle' && (
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={() => void start()}>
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
        <TypedAnswer compact demoQuestion={base.question.text} demoRetry onSubmit={(text, ms) => void finishRecord({ ...typedRecord(base.question, text, ms), questionId: base.questionId, answeredAt: new Date().toISOString() })} onVoice={start} />
      )}
      {state === 'eval' && <p className="muted small">답변을 살펴보고 있어요</p>}
      {err && <div className="alert">{err}</div>}
    </div>
  );
}
