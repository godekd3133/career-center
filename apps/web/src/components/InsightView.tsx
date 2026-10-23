import type { CompanyInsight } from '@cc/core';

export function InsightView({ insight, compact = false }: { insight: CompanyInsight; compact?: boolean }) {
  return (
    <div className="insight">
      <p>{insight.companySummary}</p>
      <h3>인재상</h3>
      <ul className="traits">
        {insight.talentTraits.map((t) => (
          <li key={t.trait}>
            <span className={`badge ${t.verified ? 'badge--ok' : 'badge--guess'}`}>{t.verified ? '공식 확인' : '추정'}</span>
            <div>
              <strong>{t.trait}</strong> — {t.description}
              {!compact && <div className="muted small">근거: {t.evidence}</div>}
            </div>
          </li>
        ))}
      </ul>
      {!compact && (
        <>
          <h3>직무 기대 역량</h3>
          <div className="chips">
            {insight.roleExpectations.map((r) => (
              <span key={r} className="chip static">
                {r}
              </span>
            ))}
          </div>
          <h3>기출·후기 질문</h3>
          {insight.pastQuestions.length === 0 ? (
            <p className="muted small">확인된 기출 질문이 없습니다. 아는 질문이 있으면 메모란에 적어 주세요.</p>
          ) : (
            <ul className="list">
              {insight.pastQuestions.map((q) => (
                <li key={q.question}>
                  {q.question} <span className="muted small">— {q.source}</span>
                </li>
              ))}
            </ul>
          )}
          {insight.sources.length > 0 && (
            <details>
              <summary>출처 {insight.sources.length}건</summary>
              <ul className="list small">
                {insight.sources.map((s, i) => (
                  <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</li>
                ))}
              </ul>
            </details>
          )}
          {insight.caveats && <p className="note small">⚠ {insight.caveats}</p>}
        </>
      )}
    </div>
  );
}
