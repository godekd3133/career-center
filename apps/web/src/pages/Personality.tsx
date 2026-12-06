import { AlertCircle, ArrowLeft } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { PERSONALITY_ITEMS, scorePersonality, rng, type PersonalityResult } from '@cc/core';
import { addTest, uid, useTests } from '../lib/store.ts';
import { TestHistory } from '../components/TestHistory.tsx';

const isPersonality = (t: { kind: string }) => t.kind === 'personality';

const SCALE = ['전혀 아니다', '아니다', '보통', '그렇다', '매우 그렇다'];

export function PersonalityPage() {
  const [, setTests] = useTests();
  // 짝 문항이 붙어 나오지 않도록 섞는다
  const items = useMemo(() => {
    const r = rng(Date.now() % 100000);
    return [...PERSONALITY_ITEMS].sort(() => r() - 0.5);
  }, []);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [i, setI] = useState(-1);
  const [result, setResult] = useState<PersonalityResult | null>(null);
  const startedAt = useRef(0);

  const pick = (v: number) => {
    const next = { ...answers, [items[i].id]: v };
    setAnswers(next);
    if (i < items.length - 1) setI(i + 1);
    else {
      const r = scorePersonality(next, Date.now() - startedAt.current);
      setResult(r);
      setTests((list) => addTest(list, { id: uid(), kind: 'personality', createdAt: new Date().toISOString(), score: r.consistency, detail: r }));
    }
  };

  if (result)
    return (
      <div className="page">
        <h1>솔직하게 답한 정도 {result.consistency}점</h1>
        <p className="lead">실제 인성검사는 좋은 성향보다 솔직하고 한결같이 답했는지를 먼저 봐요.</p>
        {result.warnings.length > 0 && (
          <div className="card warn-block">
            {result.warnings.map((w) => (
              <p key={w} className="warn-line"><AlertCircle size={18} /> {w}</p>
            ))}
          </div>
        )}
        <div className="card">
          <h2>나의 성향</h2>
          {result.scores.map((s) => (
            <div key={s.dimension} className="bar-row">
              <span>{s.label}</span>
              <div className="bar">
                <div className="bar-fill" style={{ width: `${s.score}%` }} />
              </div>
              <span className="num">{s.score}</span>
            </div>
          ))}
          <p className="muted small">
            너무 좋게 답한 정도 {result.lieScore}점, 한 문항에 평균 {result.avgSecPerItem}초
          </p>
        </div>
        {result.inconsistentPairs.length > 0 && (
          <div className="card">
            <h2>비슷한데 다르게 답한 문항</h2>
            {result.inconsistentPairs.map(([a, b]) => (
              <div key={a} className="diff">
                <div>{a}</div>
                <div>{b}</div>
              </div>
            ))}
          </div>
        )}
        <TestHistory match={isPersonality} />
        <a className="btn" href="#/practice">
          연습으로
        </a>
      </div>
    );

  if (i < 0)
    return (
      <div className="page center narrow">
        <a href="#/practice/tests" className="back small" style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} /> 인적성 검사 준비
        </a>
        <h1>인성검사 연습</h1>
        <p className="lead">{items.length}문항이에요. 깊게 고민하지 말고 3~5초 안에 떠오르는 대로 답해 주세요. 비슷한 문항이 섞여 있어요.</p>
        <button
          className="btn btn--primary btn--lg"
          onClick={() => {
            startedAt.current = Date.now();
            setI(0);
          }}
        >
          시작하기
        </button>
        <TestHistory match={isPersonality} />
      </div>
    );

  return (
    <div className="page center narrow">
      <div className="meter">
        <div className="meter-fill" style={{ width: `${(i / items.length) * 100}%` }} />
      </div>
      <div className="muted small">
        {i + 1} / {items.length}
      </div>
      <h2 className="pq">{items[i].text}</h2>
      <div className="likert">
        {SCALE.map((label, k) => (
          <button key={label} className={answers[items[i].id] === k + 1 ? 'selected' : ''} onClick={() => pick(k + 1)}>
            <span className="num">{k + 1}</span>
            {label}
          </button>
        ))}
      </div>
      {i > 0 && (
        <button className="btn btn--ghost btn--sm" onClick={() => setI(i - 1)}>
          이전 문항
        </button>
      )}
    </div>
  );
}
