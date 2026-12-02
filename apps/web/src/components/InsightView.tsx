import { Fragment, type ReactNode } from 'react';
import { BUSINESS_FACT_LABEL, cleanCompanySummary, newsWhen, pastQuestionNote, type CompanyInsight } from '@cc/core';
import { safeHref } from '../lib/safeHref.ts';
import { SlideDeck } from './unfold/SlideDeck.tsx';

/** 지원 동기에 꺼낼 만한 최근 소식. 확인한 페이지가 있는 것만 서버가 남긴다 */
export function RecentNewsList({ news }: { news: CompanyInsight['recentNews'] }) {
  if (!news?.length) return null;
  return (
    <>
      <h3>요즘 이런 소식이 있어요</h3>
      <ul className="list small">
        {news.map((n) => (
          <li key={n.title}>
            {safeHref(n.url) ? (
              <a href={safeHref(n.url)!} target="_blank" rel="noreferrer">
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

const Linked = ({ url, children }: { url: string | null; children: ReactNode }) =>
  safeHref(url) ? (
    <a href={safeHref(url)!} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : (
    <>{children}</>
  );

/** 대표 제품군과 최근 신제품. "우리 제품 중 개선하고 싶은 것" 같은 질문에 꺼낼 거리 */
export function ProductList({ products, company }: { products: CompanyInsight['products']; company: string }) {
  if (!products?.length) return null;
  const main = products.filter((p) => !p.isNew);
  const fresh = products.filter((p) => p.isNew);
  return (
    <>
      <h3>{company} 제품, 이 정도는 알고 가요</h3>
      {main.length > 0 && (
        <ul className="list small">
          {main.map((p) => (
            <li key={p.name}>
              <strong>
                <Linked url={p.url}>{p.name}</Linked>
              </strong>
              {p.note && <span className="muted"> {p.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {fresh.length > 0 && (
        <ul className="list small">
          {fresh.map((p) => (
            <li key={p.name}>
              <span className="badge badge--rec">새로 나왔어요</span>{' '}
              <strong>
                <Linked url={p.url}>{p.name}</Linked>
              </strong>
              {p.note && <span className="muted"> {p.note}</span>}
              {newsWhen(p.when) && <span className="muted"> {newsWhen(p.when)}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** 임원면접에서 묻는 사업 이야기: 돈을 버는 구조, 수익원, 실적, 이슈, 경쟁사. 확인한 곳을 함께 보여 준다 */
export function BusinessFactList({ facts }: { facts: CompanyInsight['businessFacts'] }) {
  if (!facts?.length) return null;
  const kinds = (Object.keys(BUSINESS_FACT_LABEL) as (keyof typeof BUSINESS_FACT_LABEL)[]).filter((k) => facts.some((f) => f.kind === k));
  return (
    <>
      <h3>임원면접에서 물을 사업 이야기</h3>
      <ul className="list small">
        {kinds.map((k) => (
          <li key={k}>
            <strong>{BUSINESS_FACT_LABEL[k]}</strong>
            {facts
              .filter((f) => f.kind === k)
              .map((f) => (
                <div key={f.text}>
                  {f.text}{' '}
                  <span className="muted">
                    <Linked url={f.url}>{f.source}</Linked>
                  </span>
                </div>
              ))}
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
export function InsightView({ insight, company, compact = false, deck = false }: { insight: CompanyInsight; company: string; compact?: boolean; deck?: boolean }) {
  const grounded = insight.talentTraits.filter((t) => t.verified);
  // 묶음마다 한 덩어리. deck이면 한 장씩 넘겨 보고(목표 회사 알아보기), 아니면 차례로 펼친다
  const parts: { key: string; label: string; node: ReactNode }[] = [];
  if (insight.recentNews?.length) parts.push({ key: 'news', label: '요즘 소식', node: <RecentNewsList news={insight.recentNews} /> });
  if (insight.products?.length) parts.push({ key: 'products', label: '제품', node: <ProductList products={insight.products} company={company} /> });
  if (!compact && insight.businessFacts?.length) parts.push({ key: 'business', label: '사업 이야기', node: <BusinessFactList facts={insight.businessFacts} /> });
  parts.push({
    key: 'traits',
    label: '보여 줄 모습',
    node: (
      <>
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
      </>
    ),
  });
  if (!compact && insight.roleExpectations.length > 0)
    parts.push({
      key: 'role',
      label: '직무 역량',
      node: (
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
      ),
    });
  if (!compact && insight.pastQuestions.length > 0)
    parts.push({
      key: 'past',
      label: '나왔던 질문',
      node: (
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
      ),
    });
  const sources = !compact && grounded.length > 0 && insight.sources.length > 0 && (
    <details>
      <summary>참고한 페이지 {insight.sources.length}개</summary>
      <ul className="list small">
        {insight.sources.map((s, i) => (
          <li key={i}>{safeHref(s.url) ? <a href={safeHref(s.url)!} target="_blank" rel="noreferrer">{s.title}</a> : s.title}</li>
        ))}
      </ul>
    </details>
  );
  return (
    <div className={`insight ${deck ? 'insight--deck' : ''}`}>
      {cleanCompanySummary(insight.companySummary) && <p>{cleanCompanySummary(insight.companySummary)}</p>}
      {deck ? (
        <SlideDeck label={`${company} 알아본 것`} chips slides={parts.map((x) => ({ key: x.key, label: x.label, body: <div className="insight-page">{x.node}</div> }))} />
      ) : (
        parts.map((x) => <Fragment key={x.key}>{x.node}</Fragment>)
      )}
      {sources}
    </div>
  );
}
