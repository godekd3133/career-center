import { useRef, useState } from 'react';
import { analyzeSpeech, digestProfile, type AnswerRecord, type InterviewSession, type SpeechMetrics } from '@cc/core';
import { api } from '../lib/api.ts';
import { getSession, saveSession, useProfile } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { AnswerRecorder, type RecorderUpdate } from '../lib/recorder.ts';
import { InsightView } from '../components/InsightView.tsx';

const LEVEL_LABEL = { strong: '잘 드러남', partial: '일부', missing: '드러나지 않음', conflict: '충돌' } as const;

export function ReportPage({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<InterviewSession | undefined>(() => getSession(sessionId));
  const [summarizing, setSummarizing] = useState(false);
  if (!session) return <div className="page"><p>보고서를 찾을 수 없습니다.</p></div>;

  const update = (s: InterviewSession) => {
    saveSession(s);
    setSession(s);
  };
  const groups = session.questions
    .map((q) => ({ q, attempts: session.answers.filter((a) => a.questionId === q.id) }))
    .filter((g) => g.attempts.length > 0);
  const first = groups.map((g) => g.attempts[0]);
  const avg = (f: (m: SpeechMetrics) => number) => Math.round((first.reduce((s, a) => s + f(a.metrics), 0) / Math.max(1, first.length)) * 10) / 10;
  const fillerTop = new Map<string, number>();
  first.forEach((a) => a.metrics.fillers.forEach((f) => fillerTop.set(f.word, (fillerTop.get(f.word) ?? 0) + f.count)));
  const s = session.summary;

  const resummarize = async () => {
    setSummarizing(true);
    try {
      update({ ...session, summary: await api.summary(session.provider, session.target, session.insight, session.answers) });
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <div className="page report">
      <div className="eyebrow">모의면접 보고서 · {new Date(session.createdAt).toLocaleString('ko-KR')}</div>
      <h1>
        {session.target.company} · {session.target.role}
      </h1>
      {session.provider === 'demo' && <div className="note">체험 모드 결과입니다. 발화 지표는 실제 측정값이고, 내용 평가는 규칙 기반 예시입니다.</div>}

      <section className="score-row">
        <div className="score-card big">
          <span>종합</span>
          <strong>{s?.overallScore ?? '—'}</strong>
        </div>
        <div className="score-card">
          <span>전달력</span>
          <strong>{avg((m) => m.deliveryScore)}</strong>
        </div>
        <div className="score-card">
          <span>필러워드</span>
          <strong>
            {avg((m) => m.fillerPerMin)}
            <small>/분</small>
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
          <span>2.5초+ 끊김</span>
          <strong>{first.reduce((x, a) => x + a.metrics.longPauses, 0)}</strong>
        </div>
      </section>

      {s ? (
        <section className="card">
          <h2>{s.headline}</h2>
          <h3>다음 연습까지 고칠 3가지</h3>
          <ol className="priorities">
            {s.topPriorities.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ol>
          <h3>인재상별로 보여준 정도</h3>
          <ul className="traits">
            {s.traitCoverage.map((t) => (
              <li key={t.trait}>
                <span className={`badge lv-${t.level}`}>{LEVEL_LABEL[t.level]}</span>
                <div>
                  <strong>{t.trait}</strong> — {t.comment}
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
                  “{w}” {c}회
                </span>
              ))}
            </div>
          )}
          <h3>다음 연습 계획</h3>
          <ul>
            {s.nextPracticePlan.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="card">
          <p>종합 요약이 아직 없습니다.</p>
          <button className="btn" disabled={summarizing} onClick={resummarize}>
            {summarizing ? '요약 중…' : '종합 요약 만들기'}
          </button>
        </div>
      )}

      <h2>문항별 피드백</h2>
      {groups.map(({ q, attempts }, i) => (
        <QuestionReport key={q.id} n={i + 1} attempts={attempts} session={session} onUpdate={update} />
      ))}

      <details className="card">
        <summary>이번 면접에 쓴 회사 조사 결과</summary>
        <InsightView insight={session.insight} />
      </details>

      <div className="row">
        <button className="btn btn--primary" onClick={() => go('setup')}>
          새 모의면접
        </button>
        <button className="btn btn--ghost" onClick={() => window.print()}>
          인쇄 / PDF 저장
        </button>
      </div>
    </div>
  );
}

function highlight(text: string, m: SpeechMetrics) {
  const words = new Set(m.fillers.map((f) => f.word));
  return text.split(/(\s+)/).map((tok, i) => (words.has(tok.replace(/[.,]$/, '')) || /^(으*음+|어+|아{2,})$/.test(tok) ? <mark key={i}>{tok}</mark> : tok));
}

function MetricChips({ m }: { m: SpeechMetrics }) {
  return (
    <div className="chips">
      <span className={`chip static ${m.timeStatus !== 'ok' ? 'warn' : ''}`}>
        ⏱ {m.durationSec}초 / {m.timeLimitSec}초{m.timeStatus === 'over' ? ` (+${m.overBySec})` : m.timeStatus === 'too-short' ? ' (짧음)' : ''}
      </span>
      <span className={`chip static ${m.fillerPerMin >= 3 ? 'warn' : ''}`}>필러 {m.fillerTotal}회</span>
      <span className={`chip static ${m.longPauses ? 'warn' : ''}`}>끊김 {m.longPauses}</span>
      <span className={`chip static ${m.repetitions.length ? 'warn' : ''}`}>반복 {m.repetitions.length}</span>
      <span className={`chip static ${m.paceStatus !== 'ok' ? 'warn' : ''}`}>
        속도 {m.syllablesPerMin}음절/분{m.paceStatus === 'fast' ? ' 빠름' : m.paceStatus === 'slow' ? ' 느림' : ''}
      </span>
      <span className="chip static">전달력 {m.deliveryScore}</span>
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
      <p className="muted small">의도: {a.question.intent}</p>
      <MetricChips m={a.metrics} />
      {attempts.length > 1 && <Compare before={firstTry} after={a} />}
      <blockquote className="transcript">
        {a.transcript ? highlight(a.rawTranscript.length > a.transcript.length ? a.rawTranscript : a.transcript, a.metrics) : <span className="muted">(인식된 답변 없음)</span>}
      </blockquote>
      {a.metrics.notes.length > 0 && (
        <ul className="notes">
          {a.metrics.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {a.feedbackError && <div className="alert">평가 실패: {a.feedbackError}</div>}
      {fb && (
        <div className="feedback">
          <div className="mini-scores">
            <span>내용 {fb.contentScore}</span>
            <span>전달 {fb.deliveryScore}</span>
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
                    <strong>{t.trait}</strong> — {t.comment}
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
          <details>
            <summary>이렇게 말해보면 어떨까요 (개선 답변 예시)</summary>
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
            if (rec) onUpdate({ ...session, answers: [...session.answers, rec] });
          }}
        />
      ) : (
        <button className="btn btn--sm" onClick={() => setRetrying(true)}>
          ↻ 이 질문 다시 답하기
        </button>
      )}
    </section>
  );
}

function Compare({ before, after }: { before: AnswerRecord; after: AnswerRecord }) {
  const rows: [string, number, number, boolean][] = [
    ['전달력', before.metrics.deliveryScore, after.metrics.deliveryScore, true],
    ['필러(회)', before.metrics.fillerTotal, after.metrics.fillerTotal, false],
    ['끊김', before.metrics.longPauses, after.metrics.longPauses, false],
    ['시간(초)', before.metrics.durationSec, after.metrics.durationSec, false],
  ];
  if (before.feedback && after.feedback) rows.push(['내용', before.feedback.contentScore, after.feedback.contentScore, true]);
  return (
    <table className="compare">
      <thead>
        <tr>
          <th />
          <th>첫 시도</th>
          <th>최근</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, b, a, higherBetter]) => {
          const better = higherBetter ? a > b : a < b;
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
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [state, setState] = useState<'idle' | 'rec' | 'eval'>('idle');
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);

  const start = async () => {
    const r = new AnswerRecorder(setLive, setErr);
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const stop = async () => {
    if (!rec.current) return;
    setState('eval');
    const r = await rec.current.stop();
    const metrics = analyzeSpeech({ transcript: r.transcript, rawTranscript: r.rawTranscript, durationMs: r.durationMs, timeLimitSec: base.question.timeLimitSec, pauses: r.pauses, segments: r.segments });
    const record: AnswerRecord = { ...base, transcript: r.transcript, rawTranscript: r.rawTranscript, segments: r.segments, pauses: r.pauses, durationMs: r.durationMs, metrics, feedback: undefined, feedbackError: undefined };
    try {
      record.feedback = await api.evaluate({ provider: session.provider, target: session.target, insight: session.insight, question: base.question, transcript: r.transcript, metrics, profileDigest: digestProfile(profile) });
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
            🎙 다시 답하기 시작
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
            ■ 끝내기 ({Math.floor((live?.elapsedMs ?? 0) / 1000)}초 / {base.question.timeLimitSec}초)
          </button>
        </>
      )}
      {state === 'eval' && <p className="muted small">평가 중…</p>}
      {err && <div className="alert">{err}</div>}
    </div>
  );
}
