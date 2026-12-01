import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Award, Bookmark, BookmarkCheck, Clock, ExternalLink, MapPin, Search, Sparkles, X } from 'lucide-react';
import { careerFits, companyName, deadlineLabel, dedupeJobs, preferredCerts, withExperienceReason, dday, postingPeriod, sortJobs, type CompanySize, type JobSort, type PostingFromImage, filled, type JobPosting, type ScoredJob } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { useSavedJobs, useSettings } from '../lib/store.ts';
import { api } from '../lib/api.ts';
import { Dialog, DialogCloseButton } from './Dialog.tsx';
import { CompanyCard } from './CompanyCard.tsx';
import { logoName, logoUrl } from '../lib/company.ts';
import { usePrefetchOnView } from '../lib/companyPrefetch.ts';
import { PostingImage } from './PostingImage.tsx';
import { careerJobs, jobDetail, prefetchDetails, readyDetail, searchJobs, useRecommended, type CareerGroup, type SearchFilters } from '../lib/jobs.ts';
import { playFlight, rememberFlight } from '../lib/flight.ts';
import '../deadline.css';
import { safeHref } from '../lib/safeHref.ts';

type AnyJob = JobPosting & { reasons?: string[]; strong?: boolean };

/** 회사 동그라미: 회사 이름 첫 글자 */
// 로고가 없는 회사는 이번에 다시 묻지 않는다
const noLogo = new Set<string>();

/**
 * 회사 동그라미: 회사 공식 홈페이지 로고가 있으면 로고, 없으면 회사 이름 첫 글자.
 * 로고는 서버가 회사 홈페이지를 아는 회사만 있다. 잘 알려진 회사는 바로, 나머지는 공고 주소(url)로 서버가 홈페이지를 알아본 뒤.
 */
export function CompanyMark({ company, color, size = 44, url }: { company: string; color?: string; size?: number; url?: string }) {
  const name = logoName(company);
  const [logo, setLogo] = useState<'loading' | 'ok' | 'none'>(noLogo.has(name) ? 'none' : 'loading');
  // 처음 보는 회사는 서버가 홈페이지를 알아보는 동안 없다고 답할 수 있어서, 한 번만 잠시 뒤에 다시 묻는다
  const [retry, setRetry] = useState(0);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span className={`co-mark ${logo === 'ok' ? 'has-logo' : ''}`} style={{ width: size, height: size, background: logo === 'ok' ? '#fff' : color || 'var(--primary-soft)', fontSize: size * 0.42 }} aria-hidden>
      {logo !== 'ok' && (name.slice(0, 1) || '?')}
      {logo !== 'none' && name && (
        <img
          src={logoUrl(name, url, !!retry)}
          alt=""
          loading="lazy"
          onLoad={() => setLogo('ok')}
          onError={() => {
            if (!retry) {
              timer.current = window.setTimeout(() => setRetry(1), 6000);
              return;
            }
            noLogo.add(name);
            setLogo('none');
          }}
        />
      )}
    </span>
  );
}

/** 마감 3일 안은 빨간색으로 깜빡이고, 일주일 안은 분홍색 */
export function ddayTone(d: string) {
  if (d === '오늘 마감' || /^D-[0-3]$/.test(d)) return 'urgent';
  return /^D-[4-7]$/.test(d) ? 'soon' : '';
}

function DDay({ job }: { job: Pick<JobPosting, 'deadline' | 'postingText' | 'deadlineTime'> }) {
  const d = dday(job);
  return <span className={`dday ${ddayTone(d)}`}>{d}</span>;
}

/**
 * 밤 12시가 아닌 마감 시각 ("금요일 오후 6시 마감"). 시각을 모르거나 밤 12시 마감이면 그리지 않는다.
 * 색은 D-day와 같은 규칙 (3일 안 빨강, 일주일 안 분홍)
 */
export function DueTime({ job, big = false }: { job: Pick<JobPosting, 'deadline' | 'postingText' | 'deadlineTime'>; big?: boolean }) {
  const label = deadlineLabel(job);
  if (!label) return null;
  return (
    <span className={`due-time ${big ? 'due-time--big' : ''} ${ddayTone(dday(job))}`}>
      <Clock size={big ? 18 : 13} aria-hidden /> {label}
    </span>
  );
}

/** 공고 우대사항의 자격증 중 내게 없는 것. 시험 날짜는 지어내지 않고 공식 일정 사이트만 잇는다 */
function CertHint({ text }: { text: string }) {
  const { profile } = useJourney();
  const certs = preferredCerts(text, profile.certifications);
  if (!certs.length) return null;
  const sites = [...new Map(certs.filter((c) => c.site).map((c) => [c.site!.url, c.site!])).values()];
  return (
    <p className="cert-hint small">
      <Award size={14} aria-hidden /> 우대 자격증: {certs.map((c) => c.name).join(', ')}
      {sites.map((site) => (
        <a key={site.url} href={site.url} target="_blank" rel="noreferrer">
          {site.name}에서 시험 일정 보기 <ExternalLink size={12} aria-hidden />
        </a>
      ))}
    </p>
  );
}

// 채용 사이트가 비워 둔 칸에 넣는 말은 보여 주지 않는다 (예전에 저장한 공고에는 남아 있을 수 있다)
const shown = (list: string[]) => [...new Set(list.map(filled).filter(Boolean))];

export function JobRow({ job, onOpen }: { job: AnyJob; onOpen: (j: AnyJob) => void }) {
  const meta = shown([job.career, job.location, job.employment]);
  // 화면에 보이면 회사 정보를 뒤에서 미리 받아, 상세를 열자마자 회사 정보가 보이게 한다
  const rowRef = useRef<HTMLButtonElement>(null);
  usePrefetchOnView(rowRef, { company: job.company, location: job.location });
  return (
    <button
      ref={rowRef}
      className={`job-row ${job.strong ? 'job-row--strong' : ''}`}
      // 손가락이 닿거나 마우스가 올라오면 상세를 미리 받아, 열었을 때 기다리는 시간을 줄인다
      onPointerEnter={() => void prefetchDetails([job.id])}
      onPointerDown={() => void prefetchDetails([job.id])}
      onClick={(e) => {
        rememberFlight(e.currentTarget);
        onOpen(job);
      }}
    >
      <CompanyMark company={job.company} color={job.color} url={job.url} />
      <span className="job-main">
        {job.strong && <span className="job-strong">가장 잘 맞아요</span>}
        <span className="job-co">{companyName(job.company)}</span>
        <strong className="job-role">{job.role}</strong>
        <span className="job-tags">
          {job.size && <span className="tag-size">{job.size}</span>}
          {meta.map((m) => (
            <span key={m}>{m}</span>
          ))}
        </span>
        {postingPeriod(job) && <span className="job-period">{postingPeriod(job)}</span>}
        <DueTime job={job} />
        {job.reasons?.[0] && (
          <span className="job-why">
            <Sparkles size={13} /> {job.reasons[0]}
          </span>
        )}
      </span>
      <DDay job={job} />
    </button>
  );
}

/** 공고 상세: 아래에서 올라오는 시트 */
/** 목록에서 받은 공고에 상세를 합친다 */
function withDetail(base: AnyJob, d: JobPosting): AnyJob {
  // 회사 채용 사이트 공고(career-)는 목록에서 받은 정보가 더 정확해서 본문(글, 그림)만 합친다
  if (base.id.startsWith('career-')) return d.postingText || d.images?.length ? { ...base, postingText: d.postingText || base.postingText, images: d.images ?? base.images, hasDetail: d.hasDetail } : base;
  return d.postingText.length > base.postingText.length ? { ...base, ...d, reasons: base.reasons } : base;
}

export function JobSheet({ job: base, onClose, action }: { job: AnyJob; onClose: () => void; action?: { label: string; run: (j: AnyJob) => void } }) {
  const [saved, setSaved] = useSavedJobs();
  // 열면 상세와 원문을 읽어 와 본문을 채운다
  // 미리 받아 둔 상세가 있으면 열자마자 본문을 보여 준다
  const early = readyDetail(base.id);
  const [job, setJob] = useState<AnyJob>(() => (early ? withDetail(base, early) : base));
  const [reading, setReading] = useState(!base.hasDetail && !early);
  // 그림으로 올린 공고: AI가 그림을 글로 옮긴다
  const [settings] = useSettings();
  const [ocr, setOcr] = useState<{ busy: boolean; error: string; positions: PostingFromImage['positions'] }>({ busy: false, error: '', positions: [] });
  const readImages = async () => {
    if (!job.images?.length) return;
    setOcr({ busy: true, error: '', positions: [] });
    try {
      const r = await api.postingImage(settings.provider, companyName(job.company), job.role, job.images);
      if (!r.text.trim()) throw new Error('그림에서 글을 찾지 못했어요. 원문에서 직접 확인해 주세요.');
      setJob((j) => ({ ...j, postingText: r.text, hasDetail: true }));
      setOcr({ busy: false, error: '', positions: r.positions.filter((p) => p.title.trim()) });
    } catch (e) {
      setOcr({ busy: false, error: (e as Error).message, positions: [] });
    }
  };
  // 원문 서버가 잠들어 있으면 오래 걸려서, 조금 지나면 기다려 달라고 알려 준다
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let alive = true;
    const slowTimer = window.setTimeout(() => alive && setSlow(true), 6000);
    if (early) return window.clearTimeout(slowTimer);
    void jobDetail(base.id).then((d) => {
      if (!alive) return;
      if (d) setJob(withDetail(base, d));
      setReading(false);
    });
    return () => {
      alive = false;
      window.clearTimeout(slowTimer);
    };
  }, [base.id]);
  // 목록에서 눌러 열었으면, 로고와 직무 이름이 줄에서 시트 제목 자리로 날아온다
  const headRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const head = headRef.current;
    const sheet = head?.closest<HTMLElement>('.sheet');
    if (head && sheet) playFlight(sheet, head.querySelector<HTMLElement>('.co-mark'), head.querySelector<HTMLElement>('h2'));
  }, []);
  const isSaved = saved.some((s) => s.id === job.id);
  const toggle = () => setSaved((list) => (isSaved ? list.filter((s) => s.id !== job.id) : [{ ...job, reasons: undefined, strong: undefined } as JobPosting, ...list].slice(0, 100)));
  const meta = shown([job.career, job.employment, job.location]);
  return (
    <Dialog backdrop="sheet-wrap" className="sheet" label={`${job.company} ${job.role}`} onClose={onClose} closeOnBackdrop>
      <span className="sheet-grip" aria-hidden />
      <DialogCloseButton className="sheet-x">
        <X size={22} />
      </DialogCloseButton>
      <div className="sheet-head" ref={headRef}>
        <CompanyMark company={job.company} color={job.color} size={56} url={job.url} />
        <div>
          <div className="job-co">{companyName(job.company)}</div>
          <h2>{job.role}</h2>
        </div>
      </div>
      <div className="sheet-tags">
        <DDay job={job} />
        {job.size && <span className="tag tag-size">{job.size}</span>}
        {meta.map((m) => (
          <span key={m} className="tag">
            {m === job.location && <MapPin size={13} />} {m}
          </span>
        ))}
      </div>
      <DueTime job={job} big />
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
      {postingPeriod(job) && <p className="small period-line">공고 기간 {postingPeriod(job)}</p>}
      {ocr.positions.length > 1 && (
        <section className="positions">
          <h3>함께 뽑는 직무 {ocr.positions.length}개</h3>
          <ul>
            {ocr.positions.map((p) => (
              <li key={`${p.title}-${p.department}`}>
                <span>
                  <strong>{p.title}</strong>
                  <span className="muted small">{[p.department, p.career, p.location].filter(Boolean).join(', ')}</span>
                </span>
                {action && (
                  <button className="btn btn--sm" onClick={() => action.run({ ...job, role: p.title })}>
                    이 직무로
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!job.postingText && <CertHint text={job.postingText} />}
      {!!job.postingText && <pre className="posting-text">{job.postingText}</pre>}
      {!!job.images?.length && (
        <section className="posting-images" aria-label="공고 그림">
          {!job.postingText && (
            <div className="ocr-box">
              <p className="small">이 공고는 내용을 그림으로 올렸어요. AI가 그림을 글로 옮기면 자격요건으로 준비 과제와 질문을 만들 수 있어요.</p>
              <button className="btn btn--primary btn--sm" disabled={ocr.busy} onClick={readImages}>
                {ocr.busy ? '그림을 읽고 있어요' : '그림 내용 읽기'}
              </button>
              {ocr.error && <p className="muted small">{ocr.error}</p>}
            </div>
          )}
          {job.images.map((src) => (
            <PostingImage key={src} src={src} alt={`${companyName(job.company)} 채용공고 그림`} link />
          ))}
        </section>
      )}
      {reading ? (
        <div className="posting-text reading" role="status" aria-live="polite">
          <span className="sk-line" />
          <span className="sk-line short" />
          <span className="muted small">{slow ? '원문을 처음 읽을 때는 조금 걸려요. 잠시만 기다려 주세요.' : '원문을 읽고 있어요'}</span>
        </div>
      ) : (
        !job.hasDetail && !job.images?.length && <p className="muted small">이 공고는 본문을 가져오지 못했어요. 원문에서 자세한 요건을 볼 수 있어요.</p>
      )}
      <CompanyCard company={job.company} location={job.location} role={job.role} posting={job.postingText} />
      <p className="muted small">
        {job.source}에 올라온 공고예요.
      </p>
      <div className="sheet-actions">
        <button className={`btn btn--ghost icon-btn ${isSaved ? 'is-saved' : ''}`} onClick={toggle} aria-label={isSaved ? '저장 취소' : '저장하기'}>
          {isSaved ? <BookmarkCheck size={22} /> : <Bookmark size={22} />}
        </button>
        <a className="btn btn--ghost" href={safeHref(job.url) ?? undefined} target="_blank" rel="noreferrer">
          원문 보기 <ExternalLink size={16} />
        </a>
        {action && (
          <button className="btn btn--primary grow" onClick={() => action.run(job)}>
            {action.label}
          </button>
        )}
      </div>
    </Dialog>
  );
}

const CAREERS = [
  { label: '전체', value: '' },
  { label: '신입', value: '신입' },
  { label: '경력', value: '경력' },
];
const PLACES = ['', '서울', '경기', '인천', '부산', '대구', '대전', '광주'];

/** 공고 고르기: 나에게 맞는 공고, 찾기, 저장한 공고 */
export function JobBrowser({ onOpen, initialQuery = '', initialTab = 'pick' }: { onOpen: (j: AnyJob) => void; initialQuery?: string; initialTab?: 'pick' | 'search' | 'saved' }) {
  const j = useJourney();
  const [tab, setTab] = useState<'pick' | 'search' | 'saved'>(initialTab);
  const rec = useRecommended(j.profile, j.goals);
  const [saved] = useSavedJobs();
  const [q, setQ] = useState(initialQuery);
  const [filters, setFilters] = useState<SearchFilters>({ career: j.profile.careerStage === 'student' || j.profile.careerStage === 'new-grad' ? '신입' : '' });
  const [res, setRes] = useState<{ jobs: JobPosting[]; next: string | null; total: number; q: string; company?: JobPosting[]; careers?: JobPosting[] } | null>(null);
  // 회사 채용 사이트 공고 둘러보기 (검색 없이)
  const [board, setBoard] = useState<{ group: CareerGroup; jobs: JobPosting[]; pending: boolean } | null>(null);
  const [boardBusy, setBoardBusy] = useState<CareerGroup | ''>('');
  const [boardLimit, setBoardLimit] = useState(40);
  const [careersLimit, setCareersLimit] = useState(30);
  // 나에게 맞는 공고는 20개씩 보여 준다
  const [pickLimit, setPickLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // 정렬과 기업 규모: 탭마다 따로 기억한다
  const [sorts, setSorts] = useState<Record<'pick' | 'search' | 'saved', JobSort>>({ pick: 'fit', search: 'fit', saved: 'deadline' });
  const [size, setSize] = useState<CompanySize | ''>('');
  // 추천이 아닌 목록(찾기, 회사 채용 사이트, 저장)에도 살릴 수 있는 내 경험을 붙인다
  const arrange = <T extends AnyJob>(list: T[]) =>
    sortJobs(size ? list.filter((x) => x.size === size) : list, sorts[tab], rec.interest).map((x) => (x.reasons?.length ? x : withExperienceReason(x, j.profile.experiences)));
  const controls = (
    <SortBar
      sort={sorts[tab]}
      onSort={(v) => setSorts({ ...sorts, [tab]: v })}
      size={size}
      onSize={setSize}
    />
  );

  const run = async (more = false, f = filters) => {
    if (!q.trim()) return;
    setBusy(true);
    setError('');
    try {
      const r = await searchJobs(q.trim(), f, more ? (res?.next ?? undefined) : undefined);
      // 쪽을 이어 붙일 때 앞 쪽에 이미 있는 공고는 뺀다 (같은 공고가 두 번 보이지 않게)
      setRes(more && res ? { ...r, jobs: dedupeJobs([...res.jobs, ...r.jobs]), q: q.trim(), company: res.company, careers: res.careers } : { ...r, q: q.trim() });
    } catch (e) {
      // 이어 보기 위치가 만료됐으면 처음부터 다시 불러온다
      if (more && /처음부터 다시/.test((e as Error).message)) {
        setBusy(false);
        return run(false, f);
      }
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openBoard = async (group: CareerGroup) => {
    setBoardBusy(group);
    setError('');
    try {
      const r = await careerJobs(group);
      setBoard({ group, ...r });
      setBoardLimit(40);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBoardBusy('');
    }
  };
  const byCareer = (list: JobPosting[]) => list.filter((x) => careerFits(x, filters.career ?? ''));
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
              {!!rec.jobs?.length && controls}
              {rec.jobs && size && !arrange(rec.jobs).length && <div className="empty-card">{size} 공고가 아직 없어요. 다른 규모를 골라 보세요.</div>}
              <div className="job-list">{rec.jobs && arrange(rec.jobs).slice(0, pickLimit).map((x) => <JobRow key={x.id} job={x} onOpen={onOpen} />)}</div>
              {rec.jobs && arrange(rec.jobs).length > pickLimit && (
                <button className="btn btn--ghost btn--block" onClick={() => setPickLimit(pickLimit + 20)}>
                  더 보기 ({arrange(rec.jobs).length - pickLimit}개 더)
                </button>
              )}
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
          {!res && !busy && (
            <section className="career-board">
              <h3>회사 채용 사이트에서 바로 보기</h3>
              <p className="muted small">대기업, 공공기관, 외국계, 스타트업이 자기 채용 사이트에 올린 공고를 모았어요.</p>
              <div className="chip-row">
                {CAREER_GROUPS.map((g) => (
                  <button key={g} className={`chip ${board?.group === g ? 'selected' : ''}`} disabled={!!boardBusy} onClick={() => void openBoard(g)}>
                    {boardBusy === g ? '불러오고 있어요' : g}
                  </button>
                ))}
              </div>
              {boardBusy && <JobSkeleton />}
              {board && !boardBusy && (
                <>
                  <p className="muted small">
                    {board.group} 공고 {byCareer(board.jobs).length.toLocaleString()}개{board.pending ? '. 아직 읽고 있는 회사가 있어서, 잠시 뒤 다시 누르면 더 보여요.' : ''}
                  </p>
                  {byCareer(board.jobs).length === 0 && <div className="empty-card">지금 열려 있는 공고가 없어요.</div>}
                  {byCareer(board.jobs).length > 0 && controls}
                  <div className="job-list">
                    {arrange(byCareer(board.jobs))
                      .slice(0, boardLimit)
                      .map((x) => (
                        <JobRow key={`b-${x.id}`} job={x} onOpen={onOpen} />
                      ))}
                  </div>
                  {arrange(byCareer(board.jobs)).length > boardLimit && (
                    <button className="btn btn--ghost btn--block" onClick={() => setBoardLimit(boardLimit + 60)}>
                      더 보기
                    </button>
                  )}
                </>
              )}
            </section>
          )}
          {res && (
            <>
              {!!res.company?.length && (
                <section className="company-hits">
                  {new Set(res.company.map((x) => companyName(x.company))).size === 1 ? (
                    <h3>{companyName(res.company[0].company)}에서 직접 낸 공고 {res.company.length}개</h3>
                  ) : (
                    <>
                      <h3>{res.q} 그룹 공고 {res.company.length}개</h3>
                      <p className="muted small">그룹 채용 사이트에 지금 열려 있는 공고도 함께 모았어요.</p>
                    </>
                  )}
                  <div className="job-list">
                    {arrange(res.company).map((x) => (
                      <JobRow key={`c-${x.id}`} job={x} onOpen={onOpen} />
                    ))}
                  </div>
                  <h3>{res.q} 이야기가 나오는 다른 공고</h3>
                </section>
              )}
              {!!res.careers && byCareer(res.careers).length > 0 && (
                <section className="company-hits">
                  <h3>회사 채용 사이트 공고 {byCareer(res.careers).length}개</h3>
                  <div className="job-list">
                    {arrange(byCareer(res.careers))
                      .slice(0, careersLimit)
                      .map((x) => (
                        <JobRow key={`k-${x.id}`} job={x} onOpen={onOpen} />
                      ))}
                  </div>
                  {byCareer(res.careers).length > careersLimit && (
                    <button className="btn btn--ghost btn--block" onClick={() => setCareersLimit(careersLimit + 30)}>
                      회사 채용 사이트 공고 더 보기
                    </button>
                  )}
                  <h3>다른 채용 사이트 공고</h3>
                </section>
              )}
              <p className="muted small">
                {res.q} 공고 {res.total.toLocaleString()}개{res.total > res.jobs.length ? ` 중 ${res.jobs.length}개를 불러왔어요` : '예요'}
              </p>
              {res.jobs.length === 0 && <div className="empty-card">맞는 공고가 없어요. 다른 말로 찾아보세요.</div>}
              {res.jobs.length > 0 && controls}
              {size && res.jobs.length > 0 && !arrange(res.jobs).length && <div className="empty-card">불러온 공고 중에는 {size} 공고가 없어요. 더 보기로 더 불러와 보세요.</div>}
              <div className="job-list">
                {arrange(res.jobs).map((x) => (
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
            {saved.length > 0 && controls}
            {arrange(saved).map((x) => (
              <JobRow key={x.id} job={x} onOpen={onOpen} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const SORTS: [JobSort, string][] = [
  ['fit', '추천순'],
  ['newest', '최신순'],
  ['deadline', '마감 임박순'],
  ['size', '기업 규모순'],
];
const CAREER_GROUPS: CareerGroup[] = ['대기업', '공공기관', '외국계', '스타트업'];
const SIZES: (CompanySize | '')[] = ['', '대기업', '공공기관', '중견기업', '중소기업', '스타트업', '외국계'];

/** 정렬과 기업 규모 고르기 */
function SortBar({ sort, onSort, size, onSize }: { sort: JobSort; onSort: (s: JobSort) => void; size: CompanySize | ''; onSize: (s: CompanySize | '') => void }) {
  return (
    <div className="sort-bar">
      <label className="sort-select">
        <span className="sr-only">정렬</span>
        <select value={sort} onChange={(e) => onSort(e.target.value as JobSort)}>
          {SORTS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <div className="chip-row" aria-label="기업 규모">
        {SIZES.map((z) => (
          <button key={z || 'all'} className={`chip ${size === z ? 'selected' : ''}`} onClick={() => onSize(z)}>
            {z || '모든 규모'}
          </button>
        ))}
      </div>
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
