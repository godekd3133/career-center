import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { APTITUDE_LABEL, generateAptitudeSet, scoreAptitude, updateWeaknessFromAptitude, type AptitudeKind, type AptitudeQuestion, type AptitudeResult } from '@cc/core';
import { addTest, uid, useTests, useWeakness } from '../lib/store.ts';
import { TestHistory } from '../components/TestHistory.tsx';
import { go, useRoute } from '../lib/router.ts';
import { ExamRunner } from './Exam.tsx';
import { GamePage } from './Games.tsx';

const TOTAL_SEC = 12 * 60;

/** 이 화면에서 푼 적성검사 (기업형 모의검사와 다시 풀기는 detail.format이 있다) */
const isGeneralAptitude = (t: { kind: string; detail: unknown }) => t.kind === 'aptitude' && !(t.detail as { format?: string } | null)?.format;

/** #/practice/aptitude/exam/gsat, /drill/figure,logic, /game/memory 는 여기서 나눈다 */
export function AptitudePage() {
  const [, , sub, arg = ''] = useRoute();
  if (sub === 'exam') return <ExamRunner key={arg} formatId={arg} />;
  if (sub === 'drill') return <ExamRunner key={arg} kinds={arg.split(',').filter((k): k is AptitudeKind => k in APTITUDE_LABEL)} />;
  if (sub === 'game') return <GamePage key={arg} id={arg} />;
  return <GeneralAptitude />;
}

function GeneralAptitude() {
  const [, setTests] = useTests();
  const [, setWeakness] = useWeakness();
  const [questions, setQuestions] = useState<AptitudeQuestion[] | null>(null);
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<Record<string, { choice: number; ms: number }>>({});
  const [left, setLeft] = useState(TOTAL_SEC);
  const [result, setResult] = useState<AptitudeResult | null>(null);
  const shownAt = useRef(0);

  const finish = (p = picks) => {
    if (!questions) return;
    const r = scoreAptitude(questions, p);
    setResult(r);
    setWeakness((m) => updateWeaknessFromAptitude(m, r));
    setTests((list) => addTest(list, { id: uid(), kind: 'aptitude', createdAt: new Date().toISOString(), score: Math.round((r.correct / r.total) * 100), detail: r }));
  };

  useEffect(() => {
    if (!questions || result) return;
    const t = window.setInterval(() => setLeft((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [questions, result]);
  useEffect(() => {
    if (left <= 0 && questions && !result) finish();
  }, [left]);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [i, questions]);

  const start = () => {
    setQuestions(generateAptitudeSet(Date.now() % 1_000_000, 3));
    setI(0);
    setPicks({});
    setLeft(TOTAL_SEC);
    setResult(null);
  };

  if (!questions)
    return (
      <div className="page center narrow">
        <a href="#/practice/tests" className="back small" style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} /> 인적성 검사 준비
        </a>
        <h1>적성검사 연습</h1>
        <p className="lead">수열 추리, 응용 수리, 자료 해석, 언어 추리를 3문제씩 12분 동안 풀어요. 문제는 매번 새로 나와요.</p>
        <button className="btn btn--primary btn--lg" onClick={start}>
          시작하기
        </button>
        <TestHistory match={isGeneralAptitude} />
      </div>
    );

  if (result)
    return (
      <div className="page">
        <h1>
          적성검사 {result.correct} / {result.total} 정답
        </h1>
        <div className="card">
          {result.byKind.map((k) => (
            <div key={k.kind} className="bar-row">
              <span>{k.label}</span>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${(k.correct / k.total) * 100}%` }} />
              </div>
              <span className="num">
                {k.correct}/{k.total}, 문제당 {k.avgSec}초
              </span>
            </div>
          ))}
        </div>
        <TestHistory match={isGeneralAptitude} />
        <h2>풀이</h2>
        {questions.map((q, n) => {
          const p = picks[q.id];
          const ok = p?.choice === q.answerIndex;
          return (
            <div key={q.id} className={`card apt ${ok ? 'ok' : 'ng'}`}>
              <div className="muted small">
                {n + 1}. {ok ? '맞았어요' : p ? '틀렸어요' : '안 풀었어요'}
              </div>
              <p className="pre">{q.prompt}</p>
              <p>
                정답: <strong>{q.choices[q.answerIndex]}</strong>
                {p && !ok && <span className="muted"> (내 답 {q.choices[p.choice]})</span>}
              </p>
              <p className="muted small">{q.explanation}</p>
            </div>
          );
        })}
        <div className="row">
          {result.byKind.some((k) => k.correct < k.total) ? (
            <button className="btn btn--primary" onClick={() => go(`practice/aptitude/drill/${result.byKind.filter((k) => k.correct < k.total).map((k) => k.kind).join(',')}`)}>
              틀린 유형만 다시 풀기
            </button>
          ) : null}
          <button className="btn" onClick={start}>
            새 문제로 다시
          </button>
          <a className="btn btn--ghost" href="#/practice">
            연습으로
          </a>
        </div>
      </div>
    );

  const q = questions[i];
  const choose = (k: number) => {
    const prevMs = picks[q.id]?.ms ?? 0;
    const next = { ...picks, [q.id]: { choice: k, ms: prevMs + (Date.now() - shownAt.current) } };
    setPicks(next);
    if (i < questions.length - 1) setI(i + 1);
  };

  return (
    <div className="page narrow">
      <div className="row spread">
        <span className="muted small">
          {i + 1} / {questions.length}
        </span>
        <span className={`timer small ${left < 60 ? 'over' : ''}`}>
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </div>
      <div className="card">
        <p className="pre q-apt">{q.prompt}</p>
        {q.table && (
          <table className="data">
            <tbody>
              {q.table.map((row, r) => (
                <tr key={r}>
                  {row.map((c, k) => (r === 0 ? <th key={k}>{c}</th> : <td key={k}>{c}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="choices">
          {q.choices.map((c, k) => (
            <button key={k} className={`choice ${picks[q.id]?.choice === k ? 'selected' : ''}`} onClick={() => choose(k)}>
              <span className="num choice-num">{k + 1}</span> {c}
            </button>
          ))}
        </div>
      </div>
      <div className="row spread">
        <button className="btn btn--ghost btn--sm" disabled={i === 0} onClick={() => setI(i - 1)}>
          이전
        </button>
        {i < questions.length - 1 ? (
          <button className="btn btn--ghost btn--sm" onClick={() => setI(i + 1)}>
            건너뛰기
          </button>
        ) : (
          <button className="btn btn--primary btn--sm" onClick={() => finish()}>
            다 풀었어요
          </button>
        )}
      </div>
    </div>
  );
}
