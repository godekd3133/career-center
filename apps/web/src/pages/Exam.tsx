import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Clock, RotateCcw, Target } from 'lucide-react';
import {
  APTITUDE_LABEL,
  EXAM_NOTE,
  aptitudeWeaknessKey,
  examFormat,
  generateDrill,
  generateExam,
  scoreExam,
  updateWeaknessFromAptitude,
  type AptitudeKind,
  type ExamPicks,
  type ExamResult,
  type ExamSet,
} from '@cc/core';
import { addTest, uid, useQuests, useTests, useWeakness } from '../lib/store.ts';
import { TestHistory } from '../components/TestHistory.tsx';
import { go } from '../lib/router.ts';
import { confetti } from '../lib/celebrate.ts';
import { Coach } from '../components/Character.tsx';
import { ChoicePicture, QuestionVisual } from '../components/ExamVisual.tsx';
import '../exam.css';

type Phase = 'intro' | 'section' | 'between' | 'result';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}`;

/** 기업형 모의검사(formatId)나 틀린 유형 다시 풀기(kinds)를 영역별 시간으로 푼다 */
export function ExamRunner({ formatId, kinds }: { formatId?: string; kinds?: AptitudeKind[] }) {
  const format = formatId ? examFormat(formatId) : undefined;
  const [, setTests] = useTests();
  const [, setWeakness] = useWeakness();
  const [, setQuests] = useQuests();
  const [exam, setExam] = useState<ExamSet | null>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [sec, setSec] = useState(0);
  const [i, setI] = useState(0);
  const [picks, setPicks] = useState<ExamPicks>({});
  const [left, setLeft] = useState(0);
  const [result, setResult] = useState<ExamResult | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const shownAt = useRef(0);

  const make = (): ExamSet | null => {
    const seed = Date.now() % 1_000_000;
    if (format) return generateExam(format, seed);
    if (kinds?.length) return generateDrill(kinds, seed);
    return null;
  };
  const preview = useMemo(make, [formatId, kinds?.join(',')]);
  const title = format ? format.name : preview?.sections[0].title ?? '다시 풀기';

  const begin = () => {
    const e = make();
    if (!e) return;
    setExam(e);
    setSec(0);
    setI(0);
    setPicks({});
    setResult(null);
    setTimedOut(false);
    setLeft(e.sections[0].minutes * 60);
    setPhase('section');
  };

  const finish = (p: ExamPicks) => {
    if (!exam) return;
    const r = scoreExam(exam, p);
    setResult(r);
    setPhase('result');
    const at = new Date().toISOString();
    setTests((list) => addTest(list, { id: uid(), kind: 'aptitude', createdAt: at, score: Math.round((r.correct / r.total) * 100), detail: { ...r, format: exam.formatId } }));
    setWeakness((m) => updateWeaknessFromAptitude(m, r, at));
    // 약점에서 담은 과제는 그 유형을 80% 넘게 맞히면 끝난 것으로 본다
    const passed = r.byKind.filter((k) => k.total >= 3 && k.correct / k.total >= 0.8).map((k) => aptitudeWeaknessKey(k.kind));
    if (passed.length)
      setQuests((list) =>
        list.map((q) => (q.status === 'accepted' && q.weaknessKey && passed.includes(q.weaknessKey) ? { ...q, status: 'done', doneAt: at, result: `${q.target.replace(/ 문제를 자주 틀림$/, '')} 다시 풀기 통과` } : q)),
      );
    if (r.correct / r.total >= 0.8) confetti();
  };

  const nextSection = (p = picks) => {
    if (!exam) return;
    if (sec >= exam.sections.length - 1) return finish(p);
    setPhase('between');
  };

  useEffect(() => {
    if (phase !== 'section') return;
    const t = window.setInterval(() => setLeft((s) => s - 1), 1000);
    return () => window.clearInterval(t);
  }, [phase, sec]);
  useEffect(() => {
    if (phase === 'section' && left <= 0 && exam) {
      setTimedOut(true);
      nextSection();
    }
  }, [left]);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [i, sec, phase]);

  const back = (
    <a href="#/practice" className="back small">
      <ArrowLeft size={16} /> 연습
    </a>
  );

  if (!preview) {
    return (
      <div className="page narrow">
        {back}
        <div className="empty card">
          <p>찾는 연습이 없어요.</p>
        </div>
      </div>
    );
  }

  if (phase === 'intro') {
    const total = preview.sections.reduce((s, x) => s + x.count, 0);
    const minutes = preview.sections.reduce((s, x) => s + x.minutes, 0);
    return (
      <div className="page narrow">
        {back}
        <div className="exam-hero">
          <Coach pose="note" size={120} />
          <div>
            {format?.group && <span className="exam-tag">{format.group} 지원자라면</span>}
            <h1>{title}</h1>
            <p className="lead">{format ? format.summary : `${preview.sections[0].kinds.map((k) => APTITUDE_LABEL[k]).join(', ')} 문제만 모아 풀어요. 한 문제에 1분이에요.`}</p>
          </div>
        </div>
        <div className="card exam-plan">
          {preview.sections.map((s, n) => (
            <div key={n} className="exam-plan-row">
              <span className="exam-plan-no">{n + 1}</span>
              <strong>{s.title}</strong>
              <span className="muted small">
                {s.count}문항, {s.minutes}분
              </span>
            </div>
          ))}
          <div className="exam-plan-total">
            모두 {total}문항, {minutes}분이에요.{preview.sections.length > 1 ? ' 영역이 끝나면 앞 영역으로 돌아갈 수 없어요.' : ' 문제 번호를 눌러 앞뒤로 오갈 수 있어요.'}
          </div>
        </div>
        {format && <p className="small muted">{EXAM_NOTE}</p>}
        <button className="btn btn--primary btn--lg exam-start" onClick={begin}>
          시작하기
        </button>
        {/* 기업형 모의검사는 같은 검사의 지난 결과를 보여 준다 (다시 풀기는 고르는 유형이 매번 달라서 뺀다) */}
        {format && <TestHistory match={(t) => t.kind === 'aptitude' && (t.detail as { format?: string } | null)?.format === format.id} />}
      </div>
    );
  }

  if (!exam) return null;

  if (phase === 'between') {
    const done = exam.sections[sec];
    const next = exam.sections[sec + 1];
    const answered = done.questions.filter((q) => picks[q.id]).length;
    return (
      <div className="page narrow center">
        <Coach pose="cheer" size={130} />
        <h1>{done.title} 영역 끝!</h1>
        <p className="lead">
          {timedOut ? '시간이 다 됐어요. ' : ''}
          {done.questions.length}문항 중 {answered}문항을 풀었어요. 다음은 {next.title} {next.count}문항, {next.minutes}분이에요.
        </p>
        <button
          className="btn btn--primary btn--lg"
          onClick={() => {
            setSec(sec + 1);
            setI(0);
            setTimedOut(false);
            setLeft(next.minutes * 60);
            setPhase('section');
          }}
        >
          {next.title} 시작하기
        </button>
      </div>
    );
  }

  if (phase === 'result' && result) return <ExamResultView exam={exam} result={result} picks={picks} title={title} formatId={formatId} onAgain={begin} />;

  const section = exam.sections[sec];
  const q = section.questions[i];
  const last = i === section.questions.length - 1;
  const choose = (k: number) => {
    const prevMs = picks[q.id]?.ms ?? 0;
    const next = { ...picks, [q.id]: { choice: k, ms: prevMs + (Date.now() - shownAt.current) } };
    setPicks(next);
    if (!last) window.setTimeout(() => setI((n) => Math.min(n + 1, section.questions.length - 1)), 180);
  };
  const visualChoices = !!q.choiceVisuals;

  return (
    <div className="page narrow exam-run">
      <div className="exam-top">
        <span className="exam-sec">
          {exam.sections.length > 1 && <span className="muted">{sec + 1}영역 </span>}
          {section.title}
        </span>
        <span className={`timer small ${left < 60 ? 'over' : ''}`}>
          <Clock size={14} /> {fmt(left)}
        </span>
      </div>
      <div className="exam-progress" aria-hidden>
        <div style={{ width: `${((i + 1) / section.questions.length) * 100}%` }} />
      </div>
      <div className="exam-dots" role="tablist" aria-label="문항 바로 가기">
        {section.questions.map((x, n) => (
          <button key={x.id} className={`exam-dot ${n === i ? 'on' : ''} ${picks[x.id] ? 'done' : ''}`} onClick={() => setI(n)} aria-label={`${n + 1}번 문항${picks[x.id] ? ', 풀었어요' : ''}`}>
            {n + 1}
          </button>
        ))}
      </div>
      <div className="card exam-q" key={q.id}>
        <div className="exam-kind">{APTITUDE_LABEL[q.kind]}</div>
        <p className="pre q-apt">{q.prompt}</p>
        {q.visual && (
          <div className="exam-visual">
            <QuestionVisual visual={q.visual} />
          </div>
        )}
        {q.table && (
          <div className="exam-table">
            <table className="data">
              <tbody>
                {q.table.map((row, r) => (
                  <tr key={r}>
                    {row.map((c, k) => (r === 0 ? <th key={k}>{c}</th> : <td key={k}>{c}</td>))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={visualChoices ? 'exam-pics' : 'choices'}>
          {q.choices.map((c, k) =>
            visualChoices ? (
              <button key={k} className={`exam-pic ${picks[q.id]?.choice === k ? 'selected' : ''}`} onClick={() => choose(k)} aria-label={`${k + 1}번: ${c}`}>
                <span className="num choice-num">{k + 1}</span>
                <ChoicePicture v={q.choiceVisuals![k]} label={c} />
              </button>
            ) : (
              <button key={k} className={`choice ${picks[q.id]?.choice === k ? 'selected' : ''}`} onClick={() => choose(k)}>
                <span className="num choice-num">{k + 1}</span> {c}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="row spread">
        <button className="btn btn--ghost btn--sm" disabled={i === 0} onClick={() => setI(i - 1)}>
          이전
        </button>
        {!last ? (
          <button className="btn btn--ghost btn--sm" onClick={() => setI(i + 1)}>
            건너뛰기
          </button>
        ) : (
          <button className="btn btn--primary btn--sm" onClick={() => nextSection()}>
            {sec < exam.sections.length - 1 ? '이 영역 마치기' : '제출하기'}
          </button>
        )}
      </div>
    </div>
  );
}

function ExamResultView({ exam, result, picks, title, formatId, onAgain }: { exam: ExamSet; result: ExamResult; picks: ExamPicks; title: string; formatId?: string; onAgain: () => void }) {
  const [review, setReview] = useState(false);
  const rate = Math.round((result.correct / result.total) * 100);
  const missed = result.missedKinds;
  const pose = rate >= 80 ? 'cheer' : rate >= 50 ? 'note' : 'think';
  const all = exam.sections.flatMap((s) => s.questions);
  const wrongList = all.filter((q) => picks[q.id]?.choice !== q.answerIndex);
  return (
    <div className="page narrow">
      <div className="exam-score card">
        <Coach pose={pose} size={120} />
        <div>
          <div className="muted small">{title} 결과</div>
          <div className="exam-score-num">
            {result.correct}
            <span> / {result.total}</span>
          </div>
          <p className="small">{rate >= 80 ? '아주 좋아요. 이 속도를 유지해요.' : rate >= 50 ? '절반은 넘었어요. 틀린 유형만 다시 보면 금방 올라요.' : '처음엔 다들 이래요. 틀린 유형부터 하나씩 잡아 봐요.'}</p>
        </div>
      </div>

      {missed.length > 0 ? (
        <button className="card card--link exam-next" onClick={() => go(`practice/aptitude/drill/${missed.slice(0, 3).join(',')}`)}>
          <Target size={22} />
          <span className="task-body">
            <strong>틀린 유형만 다시 풀기</strong>
            <span className="muted small">{missed.slice(0, 3).map((k) => APTITUDE_LABEL[k]).join(', ')} 새 문제로 풀어요. 약점 지도에도 남겨 뒀어요.</span>
          </span>
        </button>
      ) : (
        <button className="card card--link exam-next" onClick={onAgain}>
          <RotateCcw size={22} />
          <span className="task-body">
            <strong>새 문제로 한 번 더</strong>
            <span className="muted small">다 맞혔어요. 이번엔 시간을 더 줄여 봐요.</span>
          </span>
        </button>
      )}

      {exam.sections.length > 1 && (
        <div className="card exam-bars">
          <h3 className="exam-h3">영역별</h3>
          {result.sections.map((s) => (
            <div key={s.title} className="bar-row">
              <span>{s.title}</span>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${(s.correct / s.total) * 100}%` }} />
              </div>
              <span className="num">
                {s.correct}/{s.total}
                {s.answered < s.total && <span className="muted"> ({s.total - s.answered} 안 풂)</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="card exam-bars">
        <h3 className="exam-h3">유형별</h3>
        {result.byKind.map((k) => (
          <div key={k.kind} className="bar-row">
            <span>{k.label}</span>
            <div className="bar">
              <div className={`bar-fill ${k.correct / k.total < 0.6 ? 'bar-fill--weak' : ''}`} style={{ width: `${(k.correct / k.total) * 100}%` }} />
            </div>
            <span className="num">
              {k.correct}/{k.total}, {k.avgSec}초
            </span>
          </div>
        ))}
      </div>

      <div className="row">
        <button className="btn btn--sm" onClick={() => setReview(!review)}>
          {review ? '풀이 접기' : wrongList.length ? `틀린 ${wrongList.length}문제 풀이 보기` : '풀이 보기'}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={onAgain}>
          <RotateCcw size={15} /> 새 문제로 다시
        </button>
        {formatId && (
          <a className="btn btn--ghost btn--sm" href="#/practice">
            다른 연습 고르기
          </a>
        )}
      </div>

      {review &&
        (wrongList.length ? wrongList : all).map((q) => {
          const p = picks[q.id];
          const ok = p?.choice === q.answerIndex;
          return (
            <div key={q.id} className={`card apt ${ok ? 'ok' : 'ng'}`}>
              <div className="muted small">
                {APTITUDE_LABEL[q.kind]}, {ok ? '맞았어요' : p ? '틀렸어요' : '안 풀었어요'}
              </div>
              <p className="pre">{q.prompt}</p>
              {q.visual && (
                <div className="exam-visual exam-visual--sm">
                  <QuestionVisual visual={q.visual} />
                </div>
              )}
              {q.choiceVisuals ? (
                <div className="exam-pics exam-pics--review">
                  {q.choiceVisuals.map((v, k) => (
                    <div key={k} className={`exam-pic ${k === q.answerIndex ? 'answer' : p?.choice === k ? 'mine' : ''}`}>
                      <span className="num choice-num">{k + 1}</span>
                      <ChoicePicture v={v} label={q.choices[k]} />
                    </div>
                  ))}
                </div>
              ) : (
                <p>
                  정답: <strong>{q.choices[q.answerIndex]}</strong>
                  {p && !ok && <span className="muted"> (내 답 {q.choices[p.choice]})</span>}
                </p>
              )}
              <p className="muted small">{q.explanation}</p>
            </div>
          );
        })}
    </div>
  );
}
