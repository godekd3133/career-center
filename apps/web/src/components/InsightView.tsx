import { cleanCompanySummary, newsWhen, pastQuestionNote, type CompanyInsight } from '@cc/core';

/** 지원 동기에 꺼낼 만한 최근 소식. 확인한 페이지가 있는 것만 서버가 남긴다 */
export function RecentNewsList({ news }: { news: CompanyInsight['recentNews'] }) {
  if (!news?.length) return null;
  return (
    <>
      <h3>요즘 이런 소식이 있어요</h3>
      <ul className="list small">
        {news.map((n) => (
          <li key={n.title}>
            {n.url ? (
              <a href={n.url} target="_blank" rel="noreferrer">
                {n.title}
              </a>
            ) : (
              n.title
            )}
            {newsWhen(n.when) && <span className="muted"> {newsWhen(n.when)}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * 회사 조사 결과. 근거가 확인된 항목에만 "OO 맞춤"을 붙이고,
 * 확인 여부나 정보의 한계 같은 내부 판단은 화면에 드러내지 않는다.
 */
export function InsightView({ insight, company, compact = false }: { insight: CompanyInsight; company: string; compact?: boolean }) {
  const grounded = insight.talentTraits.filter((t) => t.verified);
  return (
    <div className="insight">
      {cleanCompanySummary(insight.companySummary) && <p>{cleanCompanySummary(insight.companySummary)}</p>}
      <RecentNewsList news={insight.recentNews} />
      <h3>이번 면접에서 보여줄 모습</h3>
      <ul className="traits">
        {insight.talentTraits.map((t) => (
          <li key={t.trait}>
            {t.verified && <span className="badge badge--ok">{company} 맞춤</span>}
            <div>
              <strong>{t.trait}</strong>: {t.description}
              {!compact && t.verified && <div className="muted small">{t.evidence}</div>}
            </div>
          </li>
        ))}
      </ul>
      {!compact && (
        <>
          {insight.roleExpectations.length > 0 && (
            <>
              <h3>직무에서 기대하는 역량</h3>
              <div className="chips">
                {insight.roleExpectations.map((r) => (
                  <span key={r} className="chip static">
                    {r}
                  </span>
                ))}
              </div>
            </>
          )}
          {insight.pastQuestions.length > 0 && (
            <>
              <h3>실제로 나왔던 질문</h3>
              <ul className="list">
                {insight.pastQuestions.map((q) => {
                  const note = pastQuestionNote(q);
                  return (
                    <li key={q.question}>
                      {q.question}
                      {note && <div className="muted small">{note}</div>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {grounded.length > 0 && insight.sources.length > 0 && (
            <details>
              <summary>참고한 페이지 {insight.sources.length}개</summary>
              <ul className="list small">
                {insight.sources.map((s, i) => (
                  <li key={i}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
