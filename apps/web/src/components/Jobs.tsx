import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, BookmarkCheck, ExternalLink, MapPin, Search, Sparkles, X } from 'lucide-react';
import { companyName, dday, type JobPosting, type ScoredJob } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { useSavedJobs } from '../lib/store.ts';
import { jobDetail, searchJobs, useRecommended, type SearchFilters } from '../lib/jobs.ts';

type AnyJob = JobPosting & { reasons?: string[] };

/** 회사 동그라미: 회사 이름 첫 글자 */
export function CompanyMark({ company, color, size = 44 }: { company: string; color?: string; size?: number }) {
  const name = company.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|\(사\)/g, '').trim();
  return (
    <span className="co-mark" style={{ width: size, height: size, background: color || 'var(--primary-soft)', fontSize: size * 0.42 }} aria-hidden>
      {name.slice(0, 1) || '?'}
    </span>
  );
}

function DDay({ deadline }: { deadline: string | null }) {
  const d = dday(deadline);
  const soon = d === '오늘 마감' || /^D-[0-7]$/.test(d);
  return <span className={`dday ${soon ? 'soon' : ''}`}>{d}</span>;
}

export function JobRow({ job, onOpen }: { job: AnyJob; onOpen: (j: AnyJob) => void }) {
  const meta = [job.career, job.location, job.employment].filter(Boolean);
  return (
    <button className="job-row" onClick={() => onOpen(job)}>
      <CompanyMark company={job.company} color={job.color} />
      <span className="job-main">
        <span className="job-co">{companyName(job.company)}</span>
        <strong className="job-role">{job.role}</strong>
        <span className="job-tags">
          {meta.map((m) => (
            <span key={m}>{m}</span>
          ))}
          {job.hasDetail && <span className="tag-detail">자격요건 있음</span>}
        </span>
        {job.reasons?.[0] && (
          <span className="job-why">
            <Sparkles size={13} /> {job.reasons[0]}
          </span>
        )}
      </span>
      <DDay deadline={job.deadline} />
    </button>
  );
}

/** 공고 상세: 아래에서 올라오는 시트 */
export function JobSheet({ job: base, onClose, action }: { job: AnyJob; onClose: () => void; action?: { label: string; run: (j: AnyJob) => void } }) {
  const [saved, setSaved] = useSavedJobs();
  // 열면 상세와 원문을 읽어 와 본문을 채운다
  const [job, setJob] = useState<AnyJob>(base);
  const [reading, setReading] = useState(!base.hasDetail);
  // 원문 서버가 잠들어 있으면 오래 걸려서, 조금 지나면 기다려 달라고 알려 준다
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let alive = true;
    const slowTimer = window.setTimeout(() => alive && setSlow(true), 6000);
    void jobDetail(base.id).then((d) => {
      if (!alive) return;
      if (d && d.postingText.length > base.postingText.length) setJob({ ...base, ...d, reasons: base.reasons });
      setReading(false);
    });
    return () => {
      alive = false;
      window.clearTimeout(slowTimer);
    };
  }, [base.id]);
  const isSaved = saved.some((s) => s.id === job.id);
  const toggle = () => setSaved((list) => (isSaved ? list.filter((s) => s.id !== job.id) : [{ ...job, reasons: undefined } as JobPosting, ...list].slice(0, 100)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const meta = [job.career, job.employment, job.location].filter(Boolean);
  return createPortal(
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={`${job.company} ${job.role}`} onClick={(e) => e.stopPropagation()}>
        <span className="sheet-grip" aria-hidden />
        <button className="sheet-x" onClick={onClose} aria-label="닫기">
          <X size={22} />
        </button>
        <div className="sheet-head">
          <CompanyMark company={job.company} color={job.color} size={56} />
          <div>
            <div className="job-co">{companyName(job.company)}</div>
            <h2>{job.role}</h2>
          </div>
        </div>
        <div className="sheet-tags">
          <DDay deadline={job.deadline} />
          {meta.map((m) => (
            <span key={m} className="tag">
              {m === job.location && <MapPin size={13} />} {m}
            </span>
          ))}
        </div>
        {!!job.reasons?.length && (
          <ul className="why-list">
            {job.reasons.map((r) => (
              <li key={r}>
                <Sparkles size={15} /> {r}
              </li>
            ))}
          </ul>
        )}
        {!!job.fields.length && <p className="muted small">{job.fields.join(', ')} 분야예요.</p>}
        {!!job.postingText && <pre className="posting-text">{job.postingText}</pre>}
        {reading ? (
          <div className="posting-text reading" role="status" aria-live="polite">
            <span className="sk-line" />
            <span className="sk-line short" />
            <span className="muted small">{slow ? '원문을 처음 읽을 때는 조금 걸려요. 잠시만 기다려 주세요.' : '원문을 읽고 있어요'}</span>
          </div>
        ) : (
          !job.hasDetail && <p className="muted small">이 공고는 본문을 가져오지 못했어요. 원문에서 자세한 요건을 볼 수 있어요.</p>
        )}
        <p className="muted small">
          {job.source}에 올라온 공고예요.{job.deadline ? ` ${job.deadline}에 마감해요.` : ''}
        </p>
        <div className="sheet-actions">
          <button className="btn btn--ghost icon-btn" onClick={toggle} aria-label={isSaved ? '저장 취소' : '저장하기'}>
            {isSaved ? <BookmarkCheck size={22} /> : <Bookmark size={22} />}
          </button>
          <a className="btn btn--ghost" href={job.url} target="_blank" rel="noreferrer">
            원문 보기 <ExternalLink size={16} />
          </a>
          {action && (
            <button className="btn btn--primary grow" onClick={() => action.run(job)}>
              {action.label}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const CAREERS = [
  { label: '전체', value: '' },
  { label: '신입', value: '신입' },
  { label: '경력', value: '경력' },
];
const PLACES = ['', '서울', '경기', '인천', '부산', '대구', '대전', '광주'];

/** 공고 고르기: 나에게 맞는 공고, 찾기, 저장한 공고 */
export function JobBrowser({ onOpen, initialQuery = '' }: { onOpen: (j: AnyJob) => void; initialQuery?: string }) {
  const j = useJourney();
  const [tab, setTab] = useState<'pick' | 'search' | 'saved'>('pick');
  const rec = useRecommended(j.profile, j.goals);
  const [saved] = useSavedJobs();
  const [q, setQ] = useState(initialQuery);
  const [filters, setFilters] = useState<SearchFilters>({ career: j.profile.careerStage === 'student' || j.profile.careerStage === 'new-grad' ? '신입' : '' });
  const [res, setRes] = useState<{ jobs: JobPosting[]; next: string | null; total: number; q: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (more = false, f = filters) => {
    if (!q.trim()) return;
    setBusy(true);
    setError('');
    try {
      const r = await searchJobs(q.trim(), f, more ? (res?.next ?? undefined) : undefined);
      setRes(more && res ? { ...r, jobs: [...res.jobs, ...r.jobs], q: q.trim() } : { ...r, q: q.trim() });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const setFilter = (f: SearchFilters) => {
    setFilters(f);
    if (res) void run(false, f);
  };

  return (
    <div className="job-browser">
      <div className="seg" role="tablist">
        {(
          [
            ['pick', '나에게 맞는'],
            ['search', '찾아보기'],
            ['saved', `저장${saved.length ? ` ${saved.length}` : ''}`],
          ] as const
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'pick' && (
        <>
          {!rec.interest.roles.length && !rec.interest.skills.length ? (
            <div className="empty-card">
              <strong>어떤 일을 하고 싶은지 알려 주세요</strong>
              <p className="muted small">희망 직무와 쓸 줄 아는 기술을 적으면, 맞는 공고를 골라 이유와 함께 보여 드려요.</p>
              <a className="btn btn--primary btn--sm" href="#/me/profile">
                내 정보 채우기
              </a>
            </div>
          ) : (
            <>
              <p className="muted small">
                {[...rec.interest.roles, ...rec.interest.skills.slice(0, 3)].join(', ')}에 맞춰 골랐어요.
              </p>
              {rec.loading && !rec.jobs && <JobSkeleton />}
              {rec.error && <div className="alert">{rec.error}</div>}
              {rec.jobs?.length === 0 && <div className="empty-card">지금은 꼭 맞는 공고가 없어요. 찾아보기에서 넓게 둘러보세요.</div>}
              <div className="job-list">{rec.jobs?.map((x) => <JobRow key={x.id} job={x} onOpen={onOpen} />)}</div>
            </>
          )}
        </>
      )}

      {tab === 'search' && (
        <>
          <form
            className="search-box"
            onSubmit={(e) => {
              e.preventDefault();
              void run();
            }}
          >
            <Search size={20} />
            <input value={q} placeholder="회사나 직무 이름으로 찾아요" onChange={(e) => setQ(e.target.value)} aria-label="공고 검색" />
            <button className="btn btn--primary btn--sm" disabled={busy || !q.trim()}>
              찾기
            </button>
          </form>
          <div className="chip-row" aria-label="경력">
            {CAREERS.map((c) => (
              <button key={c.label} className={`chip ${filters.career === c.value ? 'selected' : ''}`} onClick={() => setFilter({ ...filters, career: c.value })}>
                {c.label}
              </button>
            ))}
            <span className="chip-gap" />
            {PLACES.map((p) => (
              <button key={p || 'all'} className={`chip ${(filters.location ?? '') === p ? 'selected' : ''}`} onClick={() => setFilter({ ...filters, location: p })}>
                {p || '모든 지역'}
              </button>
            ))}
          </div>
          {error && <div className="alert">{error}</div>}
          {busy && !res && <JobSkeleton />}
          {res && (
            <>
              <p className="muted small">
                {res.q} 공고 {res.total.toLocaleString()}개{res.total > res.jobs.length ? ' 중 최신순이에요' : '예요'}
              </p>
              {res.jobs.length === 0 && <div className="empty-card">맞는 공고가 없어요. 다른 말로 찾아보세요.</div>}
              <div className="job-list">
                {res.jobs.map((x) => (
                  <JobRow key={x.id} job={x} onOpen={onOpen} />
                ))}
              </div>
              {res.next && (
                <button className="btn btn--ghost btn--block" disabled={busy} onClick={() => run(true)}>
                  {busy ? '불러오고 있어요' : '더 보기'}
                </button>
              )}
            </>
          )}
        </>
      )}

      {tab === 'saved' && (
        <>
          {saved.length === 0 && <div className="empty-card">마음에 드는 공고를 저장하면 여기 모여요.</div>}
          <div className="job-list">
            {saved.map((x) => (
              <JobRow key={x.id} job={x} onOpen={onOpen} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function JobSkeleton() {
  return (
    <div className="job-list" aria-label="불러오고 있어요">
      {[0, 1, 2].map((i) => (
        <div key={i} className="job-row skeleton">
          <span className="co-mark" />
          <span className="job-main">
            <span className="sk-line" />
            <span className="sk-line short" />
          </span>
        </div>
      ))}
    </div>
  );
}

export type { AnyJob };
