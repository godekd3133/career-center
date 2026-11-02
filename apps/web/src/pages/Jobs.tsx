import { useEffect, useState } from 'react';
import { Bell, BriefcaseBusiness, CalendarClock, ChevronRight } from 'lucide-react';
import { JobBrowser, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { jobsAvailable } from '../lib/jobs.ts';
import { useGoalFromJob } from '../lib/goalFromJob.ts';
import { go } from '../lib/router.ts';
import { useInbox, type InboxItem } from '../lib/store.ts';
import { Coach } from '../components/Character.tsx';


/** 채용공고: 나에게 맞는 공고, 찾기, 저장 */
export function JobsPage() {
  const [open, setOpen] = useState<AnyJob | null>(null);
  const toGoal = { label: '목표로 만들기', run: useGoalFromJob() };
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    void jobsAvailable().then(setAvailable);
  }, []);
  return (
    <div className="page narrow">
      <div className="hello">
        <Coach pose="note" size={84} />
        <div>
          <h1>채용공고</h1>
          <p className="lead">여러 채용 사이트의 공고를 모아, 내 직무와 기술에 맞는 것부터 보여 드려요.</p>
        </div>
      </div>
      {available === false ? <div className="empty-card">지금은 공고를 불러올 수 없어요. 잠시 후 다시 열어 주세요.</div> : <JobBrowser onOpen={setOpen} />}
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={toGoal} />}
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

const ICON = { job: BriefcaseBusiness, reminder: CalendarClock, info: Bell } as const;

/** 알림함: 새 공고, 면접 알림 */
export function InboxPage() {
  const toGoal = { label: '목표로 만들기', run: useGoalFromJob() };
  const [items, setItems] = useInbox();
  const [open, setOpen] = useState<AnyJob | null>(null);
  const unread = items.filter((i) => !i.read).length;
  const markRead = (id: string) => setItems((list) => list.map((i) => (i.id === id ? { ...i, read: true } : i)));
  const tap = (i: InboxItem) => {
    markRead(i.id);
    if (i.job) setOpen(i.job);
    else if (i.url) window.location.hash = i.url.replace(/^\/?#?/, '#');
  };
  const today = new Date().toDateString();
  const groups = [
    { label: '오늘', list: items.filter((i) => new Date(i.at).toDateString() === today) },
    { label: '지난 알림', list: items.filter((i) => new Date(i.at).toDateString() !== today) },
  ].filter((g) => g.list.length);

  return (
    <div className="page narrow">
      <div className="section-head">
        <h1>알림함</h1>
        {unread > 0 && (
          <button className="link-btn" onClick={() => setItems((list) => list.map((i) => ({ ...i, read: true })))}>
            모두 읽음
          </button>
        )}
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
          <h2 className="group-label">{g.label}</h2>
          <div className="inbox-list">
            {g.list.map((i) => {
              const Icon = ICON[i.kind];
              return (
                <button key={i.id} className={`inbox-item kind-${i.kind} ${i.read ? '' : 'unread'}`} onClick={() => tap(i)}>
                  <span className="inbox-icon" aria-hidden>
                    <Icon size={20} />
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
