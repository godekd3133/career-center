import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, ExternalLink, FileSearch } from 'lucide-react';
import { companyCacheKey } from '@cc/core';
import { useCompanyPicks, useSettings } from '../lib/store.ts';
import { api } from '../lib/api.ts';
import { change, companyLookup, onCompanyChange, peekCompany, saveReport, savedReport, won, ym, ymd, type CompanyCandidate, type CompanyInfo, type CompanyLookup, type CompanyReport } from '../lib/company.ts';
import { safeHref } from '../lib/safeHref.ts';

/**
 * 공고 상세의 회사 정보: 국민연금 가입 정보(직원 수, 입사와 퇴사)와 금융감독원 전자공시(개요, 재무).
 * 둘 다 없는 작은 회사는 채용 사이트 회사 소개에 적힌 업종, 대표자, 사업 내용을 보여 준다.
 * - 어디에서도 못 찾으면 공고에 적힌 회사 이름과 지역만 담은 작은 카드를 보여 준다 (AI 보고서는 공고 글로 쓴다).
 * - 이름이 같은 곳이 여러 곳이면 "이 회사가 맞나요?"로 고르게 하고, 고른 것은 이 기기에 둔다.
 * - AI 회사 보고서는 버튼을 누를 때만 쓴다. 받은 보고서는 이 기기에 두고 다시 열면 바로 보여 준다.
 */
export function CompanyCard({ company, location = '', role = '', posting = '' }: { company: string; location?: string; role?: string; posting?: string }) {
  const [picks, setPicks] = useCompanyPicks();
  const pick = picks[company];
  // 목록에서 미리 받았거나 기기에 둔 답이 있으면 기다리지 않고 바로 그린다 (지난 답이면 뒤에서 새로 받아 바꾼다)
  const [res, setRes] = useState<CompanyLookup | null>(() => (pick === 'none' ? { status: 'none' } : peekCompany(company, pick, location)));
  useEffect(() => {
    if (pick === 'none') return setRes({ status: 'none' });
    let alive = true;
    const load = () => void companyLookup(company, pick, location).then((r) => alive && setRes(r));
    setRes(peekCompany(company, pick, location));
    load();
    const off = onCompanyChange((key) => key === companyCacheKey(company, pick, location) && load());
    return () => {
      alive = false;
      off();
    };
  }, [company, pick, location]);
  const choose = (id: string | null) => setPicks((p) => (id ? { ...p, [company]: id } : Object.fromEntries(Object.entries(p).filter(([k]) => k !== company))));

  if (!res) return null;
  const report = <CompanyReportBox company={company} pick={pick} location={location} role={role} posting={posting} />;
  if (res.status === 'none')
    return (
      <CompanyUnknown company={company} location={location} onRepick={pick === 'none' ? () => choose(null) : undefined}>
        {report}
      </CompanyUnknown>
    );
  if (res.status === 'many') return <CompanyPicker candidates={res.candidates} total={res.total ?? res.candidates.length} onChoose={choose} />;
  return (
    <CompanyFacts info={res.info} picked={!!pick} onRepick={() => choose(null)}>
      {report}
    </CompanyFacts>
  );
}

/**
 * AI 없이 바로 보이는 회사 정보만 (AI 보고서 버튼과 다시 고르기는 없음).
 * 회사 알아보기를 기다리는 동안 먼저 보여 준다. 하나로 정해진 회사가 없으면 아무것도 그리지 않는다
 */
export function CompanyFactsPeek({ company, location = '' }: { company: string; location?: string }) {
  const [picks] = useCompanyPicks();
  const pick = picks[company];
  const [res, setRes] = useState<CompanyLookup | null>(() => (pick === 'none' ? null : peekCompany(company, pick, location)));
  useEffect(() => {
    if (pick === 'none') return setRes(null);
    let alive = true;
    void companyLookup(company, pick, location).then((r) => alive && setRes(r));
    return () => {
      alive = false;
    };
  }, [company, pick, location]);
  if (res?.status !== 'found') return null;
  return <CompanyFacts info={res.info} picked={false} onRepick={() => undefined} />;
}

/** 공개된 회사 정보를 못 찾은 회사: 공고에 적힌 이름과 지역만 */
function CompanyUnknown({ company, location, onRepick, children }: { company: string; location: string; onRepick?: () => void; children?: ReactNode }) {
  return (
    <section className="co-info" aria-label="회사 정보">
      <h3>
        <Building2 size={18} /> 회사 정보
      </h3>
      <dl className="co-facts">
        <div>
          <dt>회사</dt>
          <dd>{company}</dd>
        </div>
        {location && (
          <div>
            <dt>지역</dt>
            <dd>{location}</dd>
          </div>
        )}
      </dl>
      <p className="muted small co-src">
        공개된 회사 정보를 찾지 못했어요. 국민연금 가입 정보, 금융감독원 전자공시, 채용 사이트 회사 소개를 찾아봤어요.
        {onRepick && (
          <>
            {' '}
            <button className="link-btn" onClick={onRepick}>
              다시 고르기
            </button>
          </>
        )}
      </p>
      {children}
    </section>
  );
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

function CompanyFacts({ info, picked, onRepick, children }: { info: CompanyInfo; picked: boolean; onRepick: () => void; children?: ReactNode }) {
  const facts: [string, ReactNode][] = [];
  if (info.industry) facts.push(['업종', info.industry]);
  if (info.ceo) facts.push(['대표', info.ceo]);
  if (info.founded) facts.push(['설립', ymd(info.founded)]);
  if (info.listed) facts.push(['상장', info.listed]);
  if (info.revenueText && !info.finance.length) facts.push(['매출', info.revenueText]);
  if (info.business) facts.push(['하는 일', info.business]);
  if (info.address) facts.push(['주소', info.address]);
  if (info.homepage && safeHref(info.homepage))
    facts.push([
      '홈페이지',
      <a href={safeHref(info.homepage)!} target="_blank" rel="noreferrer">
        {info.homepage.replace(/^https?:\/\//, '').replace(/\/$/, '')} <ExternalLink size={13} />
      </a>,
    ]);
  const from = [info.sources.includes('nps') && '국민연금 가입 정보', info.sources.includes('dart') && '금융감독원 전자공시', info.sources.includes('site') && '채용 사이트 회사 소개'].filter(Boolean).join('와 ');
  return (
    <section className="co-info" aria-label="회사 정보">
      <h3>
        <Building2 size={18} /> 회사 정보
        <span className="co-name">{info.name}</span>
      </h3>
      {info.employees !== null && (
        <div className="co-stats">
          <div>
            <span className="muted small">직원 수</span>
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
      {!!info.finance.length && <FinanceTable finance={info.finance} />}
      {children}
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

/**
 * 최근 12개월 직원 수 흐름 (왼쪽이 오래된 달).
 * 아래위 폭을 평균의 20% 이상으로 잡아, 몇 명 오르내린 것이 크게 흔들려 보이지 않게 한다.
 */
function HeadcountTrend({ months }: { months: CompanyInfo['months'] }) {
  const pts = [...months].reverse().filter((m) => m.employees !== null) as { ym: string; employees: number }[];
  if (pts.length < 3) return null;
  const vals = pts.map((p) => p.employees);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const half = Math.max((Math.max(...vals) - Math.min(...vals)) / 2, mean * 0.1, 1);
  const mid = (Math.max(...vals) + Math.min(...vals)) / 2;
  const lo = mid - half * 1.15;
  const span = half * 2.3;
  const W = 300;
  const H = 64;
  const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, H - ((p.employees - lo) / span) * H] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = pts[0];
  const last = pts[pts.length - 1];
  const diff = last.employees - first.employees;
  const rate = change(first.employees, last.employees);
  return (
    <figure className="co-trend">
      <figcaption>
        <strong>{diff === 0 ? '1년 사이 직원 수가 그대로예요' : `1년 사이 ${Math.abs(diff).toLocaleString('ko-KR')}명 ${diff > 0 ? '늘었어요' : '줄었어요'}`}</strong>
        {diff !== 0 && rate && <span className={`co-rate ${diff > 0 ? 'up' : 'down'}`}>{rate}</span>}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${ym(first.ym)} ${first.employees}명에서 ${ym(last.ym)} ${last.employees}명`}>
        <path d={`${line} L${W},${H} L0,${H} Z`} className="co-trend-fill" />
        <path d={line} className="co-trend-line" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="co-trend-ends muted small">
        <span>
          {ym(first.ym)} {first.employees.toLocaleString('ko-KR')}명
        </span>
        <span>
          {ym(last.ym)} {last.employees.toLocaleString('ko-KR')}명
        </span>
      </div>
    </figure>
  );
}

/** 매출과 이익: 오래된 해부터 왼쪽에서 오른쪽으로 (직원 수 흐름과 같은 방향), 위에 한 줄로 변화 */
function FinanceTable({ finance }: { finance: CompanyInfo['finance'] }) {
  const years = [...finance].sort((a, b) => a.year - b.year);
  const first = years[0];
  const last = years[years.length - 1];
  const rev = years.length > 1 ? change(first.revenue, last.revenue) : null;
  const op = years.length > 1 ? change(first.operatingProfit, last.operatingProfit) : null;
  const say = (label: string, r: string | null) => r && `${label}은 ${r.replace(/^[+-]/, '')} ${r.startsWith('-') ? '줄었' : '늘었'}`;
  const summary = [say('매출', rev), say('영업이익', op)].filter(Boolean).join('고, ');
  return (
    <div className="co-fin-wrap">
      {summary && (
        <p className="co-fin-sum">
          {first.year}년보다 {summary}어요
        </p>
      )}
      <table className="co-fin">
        <thead>
          <tr>
            <th scope="col" />
            {years.map((y) => (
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
              {years.map((y) => (
                <td key={y.year} className={(y[k] ?? 0) < 0 ? 'neg' : ''}>
                  {y[k] === null ? '-' : won(y[k]!)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** AI 회사 보고서: 누를 때만 쓴다. 이 기기에 둔 것이 있으면 바로 연다 */
function CompanyReportBox({ company, pick, location, role, posting }: { company: string; pick?: string; location: string; role: string; posting: string }) {
  const [settings] = useSettings();
  const saved = savedReport(company, pick);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ busy: boolean; error: string; report: CompanyReport | null }>({ busy: false, error: '', report: saved?.report ?? null });
  const ctrl = useRef<AbortController>();
  useEffect(() => () => ctrl.current?.abort(), []);
  const write = async () => {
    ctrl.current?.abort();
    ctrl.current = new AbortController();
    setOpen(true);
    setState((s) => ({ ...s, busy: true, error: '' }));
    try {
      const report = await api.companyReport({ provider: settings.provider, name: company, pick, location, role, posting: posting.slice(0, 8000) }, ctrl.current.signal);
      saveReport(company, pick, report);
      setState({ busy: false, error: '', report });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setState((s) => ({ ...s, busy: false, error: (e as Error).message }));
    }
  };
  if (!open)
    return (
      <button className="btn btn--primary btn--sm co-report-btn" onClick={() => (state.report ? setOpen(true) : void write())}>
        <FileSearch size={16} /> {state.report ? 'AI 회사 보고서 보기' : 'AI로 회사 보고서 쓰기'}
      </button>
    );
  const r = state.report;
  return (
    <section className="co-report" aria-label="AI 회사 보고서" aria-busy={state.busy}>
      <h4>
        <FileSearch size={16} /> AI 회사 보고서
      </h4>
      {state.busy && (
        <div className="co-report-wait" role="status">
          <span className="sk-line" />
          <span className="sk-line short" />
          <span className="muted small">햄스터가 숫자를 읽고 보고서를 쓰고 있어요</span>
        </div>
      )}
      {state.error && <p className="co-report-err small">{state.error}</p>}
      {r && !state.busy && (
        <>
          <p className="co-report-head">{r.headline}</p>
          {r.money && (
            <div>
              <h5>돈의 흐름</h5>
              <p>{r.money}</p>
            </div>
          )}
          {r.people && (
            <div>
              <h5>사람의 흐름</h5>
              <p>{r.people}</p>
            </div>
          )}
          {!!r.good.length && (
            <div>
              <h5>좋게 볼 점</h5>
              <ul className="co-report-list good">
                {r.good.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          {!!r.watch.length && (
            <div>
              <h5>더 알아볼 점</h5>
              <ul className="co-report-list watch">
                {r.watch.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          {!!r.ask.length && (
            <div>
              <h5>면접에서 물어보면 좋은 것</h5>
              <ul className="co-report-ask">
                {r.ask.map((a) => (
                  <li key={a.question}>
                    <strong>{a.question}</strong>
                    <span className="muted small">{a.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="muted small">AI가 공개된 숫자만 보고 쓴 글이라 회사 사정과 다를 수 있어요.</p>
        </>
      )}
      <div className="co-pick-actions">
        <button className="btn btn--ghost btn--sm" onClick={() => setOpen(false)} disabled={state.busy}>
          접기
        </button>
        {(r || state.error) && (
          <button className="btn btn--ghost btn--sm" onClick={() => void write()} disabled={state.busy}>
            다시 쓰기
          </button>
        )}
      </div>
    </section>
  );
}
