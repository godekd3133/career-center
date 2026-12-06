import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CompanyMark, JobBrowser, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { jobsAvailable, prefetchDetails } from '../lib/jobs.ts';
import { useJourney } from '../lib/journey.ts';
import { useGoalFromJob } from '../lib/goalFromJob.ts';
import { go } from '../lib/router.ts';
import { useInbox, type InboxItem } from '../lib/store.ts';
import { widgetJob } from '../lib/widget.ts';
import { assetImg, Coach, itemSrc } from '../components/Character.tsx';
import { toast } from '../lib/celebrate.ts';


/** 채용공고: 나에게 맞는 공고, 찾기, 저장 */
export function JobsPage({ pick }: { pick?: string }) {
  const [open, setOpen] = useState<AnyJob | null>(null);
  // 홈 화면 위젯에서 공고 카드를 눌러 들어오면(#/jobs/<id>) 그 공고를 바로 연다
  useEffect(() => {
    // 저장한 공고 마감 알림을 누르면(#/jobs/saved) 저장 탭을 연다
    const job = pick && pick !== 'saved' ? widgetJob(decodeURIComponent(pick)) : null;
    if (job) setOpen(job);
  }, [pick]);
  const toGoal = { label: '목표로 만들기', run: useGoalFromJob() };
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    void jobsAvailable().then(setAvailable);
  }, []);
  return (
    <div className="page narrow">
      <h1>채용공고</h1>
      <p className="lead">여러 채용 사이트의 공고를 모아, 내 직무와 기술에 맞는 것부터 보여 드려요.</p>
      {available === false ? <div className="empty-card">지금은 공고를 불러올 수 없어요. 잠시 후 다시 열어 주세요.</div> : <JobBrowser key={pick === 'saved' ? 'saved' : 'all'} onOpen={setOpen} initialTab={pick === 'saved' ? 'saved' : 'pick'} />}
      {open && (
        <JobSheet
          job={open}
          onClose={() => {
            setOpen(null);
            // 위젯에서 다시 같은 공고를 눌러도 열리게 주소를 되돌린다
            if (pick && pick !== 'saved') go('jobs');
          }}
          action={toGoal}
        />
      )}
    </div>
  );
}

function when(at: string) {
  const diff = Date.now() - Date.parse(at);
  const min = Math.round(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}시간 전`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d}일 전` : new Date(at).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
}

/** 알림 그림: 공고와 목표 알림은 그 회사 로고, 그 밖의 알림은 내용에 맞는 아이템 스티커 */
function InboxMark({ item }: { item: InboxItem }) {
  const { goals } = useJourney();
  if (item.job) return <CompanyMark company={item.job.company} color={item.job.color} url={item.job.url} />;
  const goalId = item.url?.match(/#\/goal\/([^/?]+)/)?.[1];
  const goal = goalId ? goals.find((g) => g.id === goalId) : undefined;
  if (goal) return <CompanyMark company={goal.company} url={goal.posting?.url || undefined} />;
  const sticker = item.url?.includes('#/jobs') ? 'laptop' : item.kind === 'reminder' ? 'certframe' : 'badge';
  return <img className="inbox-sticker" {...assetImg(itemSrc(sticker), 34)} alt="" />;
}

/** 알림함: 새 공고, 면접 알림 */
export function InboxPage() {
  const toGoal = { label: '목표로 만들기', run: useGoalFromJob() };
  const [items, setItems] = useInbox();
  const [open, setOpen] = useState<AnyJob | null>(null);
  const unread = items.filter((i) => !i.read).length;
  // 알림함을 열면 공고 상세를 미리 받아 두어, 누르자마자 본문이 보이게 한다
  const jobIds = items.filter((i) => i.job).map((i) => i.job!.id).slice(0, 12).join(',');
  useEffect(() => {
    if (jobIds) void prefetchDetails(jobIds.split(','));
  }, [jobIds]);
  const today = new Date().toDateString();
  const markRead = (id: string) => setItems((list) => list.map((i) => (i.id === id ? { ...i, read: true } : i)));
  const tap = (i: InboxItem) => {
    markRead(i.id);
    if (i.job) setOpen(i.job);
    else if (i.url) window.location.hash = i.url.replace(/^\/?#?/, '#');
  };
  // 지우고 잠깐 되돌릴 수 있게 한다. 저장 공간이 찼을 때 여기서 비우라고 안내한다
  const clear = (which: 'all' | 'old') => {
    const gone = items.filter((i) => which === 'all' || new Date(i.at).toDateString() !== today);
    if (!gone.length) return;
    if (!confirm(which === 'all' ? `알림 ${gone.length}개를 모두 지울까요?` : `지난 알림 ${gone.length}개를 지울까요?`)) return;
    const ids = new Set(gone.map((i) => i.id));
    setItems((list) => list.filter((i) => !ids.has(i.id)));
    toast('알림을 지웠어요', `${gone.length}개`, {
      ms: 6000,
      action: { label: '되돌리기', run: () => setItems((list) => [...list, ...gone.filter((g) => !list.some((i) => i.id === g.id))].sort((a, b) => b.at.localeCompare(a.at))) },
    });
  };
  const groups = [
    { label: '오늘', list: items.filter((i) => new Date(i.at).toDateString() === today) },
    { label: '지난 알림', list: items.filter((i) => new Date(i.at).toDateString() !== today) },
  ].filter((g) => g.list.length);

  return (
    <div className="page narrow">
      <div className="section-head">
        <h1>알림함</h1>
        <span className="row">
          {unread > 0 && (
            <button className="link-btn" onClick={() => setItems((list) => list.map((i) => ({ ...i, read: true })))}>
              모두 읽음
            </button>
          )}
          {items.length > 0 && (
            <button className="link-btn" onClick={() => clear('all')}>
              모두 지우기
            </button>
          )}
        </span>
      </div>
      {items.length === 0 && (
        <div className="empty card">
          <Coach pose="wave" size={100} />
          <h2>아직 온 알림이 없어요</h2>
          <p className="muted">나에게 맞는 새 공고가 올라오거나 면접 날이 다가오면 여기로 알려 드려요.</p>
          <a className="btn btn--primary" href="#/jobs">
            공고 둘러보기
          </a>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.label}>
          <h2 className="group-label">
            {g.label}
            {g.label === '지난 알림' && (
              <button className="link-btn small" style={{ marginLeft: 8 }} onClick={() => clear('old')}>
                지난 알림 지우기
              </button>
            )}
          </h2>
          <div className="inbox-list">
            {g.list.map((i) => {
              return (
                <button key={i.id} className={`inbox-item kind-${i.kind} ${i.read ? '' : 'unread'}`} onClick={() => tap(i)}>
                  <span className="inbox-icon" aria-hidden>
                    <InboxMark item={i} />
                  </span>
                  <span className="inbox-main">
                    <strong>{i.title}</strong>
                    <span className="muted small">{i.body}</span>
                    <span className="inbox-when">{when(i.at)}</span>
                  </span>
                  <ChevronRight size={18} />
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={toGoal} />}
    </div>
  );
}
