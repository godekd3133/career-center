import { useEffect, useState, type ReactNode } from 'react';
import { Building2, ExternalLink } from 'lucide-react';
import { useCompanyPicks } from '../lib/store.ts';
import { companyLookup, won, ym, ymd, type CompanyCandidate, type CompanyInfo, type CompanyLookup } from '../lib/company.ts';

/**
 * 공고 상세의 회사 정보: 국민연금 가입 정보(직원 수, 입사와 퇴사)와 금융감독원 전자공시(개요, 재무).
 * 둘 다 없는 작은 회사는 채용 사이트 회사 소개에 적힌 업종, 대표자, 사업 내용을 보여 준다.
 * - 알아본 것이 없으면 아무것도 그리지 않는다.
 * - 이름이 같은 곳이 여러 곳이면 "이 회사가 맞나요?"로 고르게 하고, 고른 것은 이 기기에 둔다.
 */
export function CompanyCard({ company, location = '' }: { company: string; location?: string }) {
  const [picks, setPicks] = useCompanyPicks();
  const pick = picks[company];
  const [res, setRes] = useState<CompanyLookup | null>(null);
  useEffect(() => {
    if (pick === 'none') return setRes({ status: 'none' });
    let alive = true;
    setRes(null);
    void companyLookup(company, pick, location).then((r) => alive && setRes(r));
    return () => {
      alive = false;
    };
  }, [company, pick, location]);
  const choose = (id: string | null) => setPicks((p) => (id ? { ...p, [company]: id } : Object.fromEntries(Object.entries(p).filter(([k]) => k !== company))));

  if (!res || res.status === 'none') return null;
  if (res.status === 'many') return <CompanyPicker candidates={res.candidates} total={res.total ?? res.candidates.length} onChoose={choose} />;
  return <CompanyFacts info={res.info} picked={!!pick} onRepick={() => choose(null)} />;
}

const FIRST = 5;
/** 이름이 같은 회사가 여러 곳일 때: 직원이 많은 곳부터 몇 곳만 먼저, 나머지는 더 보기와 지역 찾기로 */
function CompanyPicker({ candidates, total, onChoose }: { candidates: CompanyCandidate[]; total: number; onChoose: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const [q, setQ] = useState('');
  const words = q.trim().split(/\s+/).filter(Boolean);
  const hits = words.length ? candidates.filter((c) => words.every((w) => `${c.name} ${c.address ?? ''}`.includes(w))) : candidates;
  const shown = all || words.length ? hits : hits.slice(0, FIRST);
  return (
    <section className="co-info" aria-label="회사 정보">
      <h3>
        <Building2 size={18} /> 이 회사가 맞나요?
      </h3>
      <p className="muted small">
        이름이 같은 회사가 {total.toLocaleString('ko-KR')}곳 있어요.{total > candidates.length ? ` 직원이 많은 ${candidates.length}곳을 보여 드릴게요.` : ''} 맞는 곳을 고르면 직원 수와 입사, 퇴사 흐름을 보여 드릴게요.
      </p>
      {candidates.length > FIRST && <input className="co-pick-find" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="지역이나 주소로 찾아요 (예: 성남)" aria-label="후보 회사 찾기" />}
      <ul className="co-pick">
        {shown.map((c) => (
          <li key={c.id}>
            <button onClick={() => onChoose(c.id)}>
              <strong>{c.name}</strong>
              <span className="muted small">{[c.address, c.employees !== null ? `직원 ${c.employees.toLocaleString('ko-KR')}명` : ''].filter(Boolean).join(', ')}</span>
            </button>
          </li>
        ))}
        {words.length > 0 && !hits.length && <li className="muted small">맞는 곳이 없어요. 다른 말로 찾아보세요.</li>}
      </ul>
      <div className="co-pick-actions">
        {!all && !words.length && hits.length > FIRST && (
          <button className="btn btn--ghost btn--sm" onClick={() => setAll(true)}>
            {hits.length - FIRST}곳 더 보기
          </button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => onChoose('none')}>
          여기에는 없어요
        </button>
      </div>
    </section>
  );
}

function CompanyFacts({ info, picked, onRepick }: { info: CompanyInfo; picked: boolean; onRepick: () => void }) {
  const facts: [string, ReactNode][] = [];
  if (info.industry) facts.push(['업종', info.industry]);
  if (info.ceo) facts.push(['대표', info.ceo]);
  if (info.founded) facts.push(['설립', ymd(info.founded)]);
  if (info.listed) facts.push(['상장', info.listed]);
  if (info.revenueText && !info.finance.length) facts.push(['매출', info.revenueText]);
  if (info.business) facts.push(['하는 일', info.business]);
  if (info.address) facts.push(['주소', info.address]);
  if (info.homepage)
    facts.push([
      '홈페이지',
      <a href={info.homepage} target="_blank" rel="noreferrer">
        {info.homepage.replace(/^https?:\/\//, '').replace(/\/$/, '')} <ExternalLink size={13} />
      </a>,
    ]);
  const from = [info.sources.includes('nps') && '국민연금 가입 정보', info.sources.includes('dart') && '금융감독원 전자공시', info.sources.includes('site') && '채용 사이트 회사 소개'].filter(Boolean).join('와 ');
  return (
    <section className="co-info" aria-label="회사 정보">
      <h3>
        <Building2 size={18} /> 회사 정보
      </h3>
      {info.employees !== null && (
        <div className="co-stats">
          <div>
            <span className="muted small">직원</span>
            <strong>{info.employees.toLocaleString('ko-KR')}명</strong>
          </div>
          {info.hires12 !== null && (
            <div>
              <span className="muted small">최근 1년 입사</span>
              <strong className="co-in">{info.hires12.toLocaleString('ko-KR')}명</strong>
            </div>
          )}
          {info.leaves12 !== null && (
            <div>
              <span className="muted small">최근 1년 퇴사</span>
              <strong className="co-out">{info.leaves12.toLocaleString('ko-KR')}명</strong>
            </div>
          )}
        </div>
      )}
      <HeadcountTrend months={info.months} />
      {!!facts.length && (
        <dl className="co-facts">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!info.finance.length && (
        <table className="co-fin">
          <thead>
            <tr>
              <th scope="col" />
              {info.finance.map((y) => (
                <th scope="col" key={y.year}>
                  {y.year}년
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['매출', 'revenue'],
                ['영업이익', 'operatingProfit'],
                ['순이익', 'netIncome'],
              ] as const
            ).map(([label, k]) => (
              <tr key={k}>
                <th scope="row">{label}</th>
                {info.finance.map((y) => (
                  <td key={y.year} className={(y[k] ?? 0) < 0 ? 'neg' : ''}>
                    {y[k] === null ? '-' : won(y[k]!)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small co-src">
        {from}에서 가져왔어요.
        {info.employees !== null && info.asOf && ` 직원 수는 ${ym(info.asOf)} 국민연금 가입자 수라 실제와 조금 다를 수 있어요.`}
        {picked && (
          <>
            {' '}
            <button className="link-btn" onClick={onRepick}>
              다른 회사 고르기
            </button>
          </>
        )}
      </p>
    </section>
  );
}

/** 최근 12개월 직원 수 흐름 (왼쪽이 오래된 달) */
function HeadcountTrend({ months }: { months: CompanyInfo['months'] }) {
  const pts = [...months].reverse().filter((m) => m.employees !== null) as { ym: string; employees: number }[];
  if (pts.length < 3) return null;
  const vals = pts.map((p) => p.employees);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const W = 300;
  const H = 56;
  const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, H - 6 - ((p.employees - min) / span) * (H - 12)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = pts[0];
  const last = pts[pts.length - 1];
  const diff = last.employees - first.employees;
  return (
    <figure className="co-trend">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${ym(first.ym)} ${first.employees}명에서 ${ym(last.ym)} ${last.employees}명`}>
        <path d={`${line} L${W},${H} L0,${H} Z`} className="co-trend-fill" />
        <path d={line} className="co-trend-line" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="muted small">
        {ym(first.ym)}보다 {diff === 0 ? '직원 수가 그대로예요' : `${Math.abs(diff).toLocaleString('ko-KR')}명 ${diff > 0 ? '늘었어요' : '줄었어요'}`}
      </figcaption>
    </figure>
  );
}
