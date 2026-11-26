import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, PencilLine, Shuffle } from 'lucide-react';
import { daysUntil, roleSearch, type Goal } from '@cc/core';
import { CompanyMark, JobBrowser, JobRow, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { jobsAvailable, takeHandedJob, useRecommended } from '../lib/jobs.ts';
import { uid, useProfile } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';
import { useGoalFromJob } from '../lib/goalFromJob.ts';
import { usePrefetchOnView } from '../lib/companyPrefetch.ts';
import '../storySplit.css';

/** 목표 화면 아래: 나에게 맞는 공고 몇 개 */
function JobPeek() {
  const j = useJourney();
  const rec = useRecommended(j.profile, j.goals);
  const [open, setOpen] = useState<AnyJob | null>(null);
  const toGoal = useGoalFromJob();
  if (!rec.interest.roles.length && !rec.interest.skills.length) return null;
  if (!rec.loading && !rec.jobs?.length) return null;
  return (
    <section className="job-peek">
      <div className="section-head">
        <h2>나에게 맞는 공고</h2>
        <a className="link-btn" href="#/jobs">
          모두 보기
        </a>
      </div>
      <div className="job-list">{rec.jobs?.slice(0, 3).map((x) => <JobRow key={x.id} job={x} onOpen={setOpen} />)}</div>
      {open && (
        <JobSheet
          job={open}
          onClose={() => setOpen(null)}
          action={{ label: '목표로 만들기', run: toGoal }}
        />
      )}
    </section>
  );
}

/** 과제를 점으로 보여 준다: 끝낸 건 채운 점, 하고 있는 건 테두리 점 */
function QuestDots({ done, active }: { done: number; active: number }) {
  const dots = [...Array(done).fill('done'), ...Array(active).fill('active')].slice(0, 8);
  const label = active ? `과제 ${active}개 남았어요` : '과제를 다 끝냈어요';
  return (
    <span className="quest-dots" role="img" aria-label={label} title={label}>
      과제
      {dots.map((d, i) => (
        <i key={i} className={d} style={{ animationDelay: `${i * 60}ms` }} />
      ))}
    </span>
  );
}

function GoalRow({ g }: { g: Goal }) {
  const j = useJourney();
  const qs = j.quests.filter((q) => q.goalId === g.id);
  const done = qs.filter((q) => q.status === 'done').length;
  const active = qs.filter((q) => q.status === 'accepted').length;
  const sessions = j.sessions.filter((s) => s.goalId === g.id && s.answers.length).length;
  const dday = g.interviewDate ? daysUntil(g.interviewDate) : null;
  const rowRef = useRef<HTMLAnchorElement>(null);
  usePrefetchOnView(rowRef, { company: g.company, location: g.posting?.location ?? '' });
  return (
    <a ref={rowRef} href={`#/goal/${g.id}`} className={`card card--link goal-row ${g.archivedAt ? 'is-archived' : ''}`}>
      <CompanyMark company={g.company} size={48} url={g.posting?.url} />
      <div className="grow">
        <strong className="goal-name">{g.company}</strong>
        <div className="muted">{g.role}</div>
      </div>
      <div className="goal-facts small">
        {!g.archivedAt && dday !== null && <span className={`dday ${dday >= 0 && dday <= 3 ? 'urgent' : ''}`}>{dday > 0 ? `D-${dday}` : dday === 0 ? 'D-Day' : '면접 끝'}</span>}
        {qs.length > 0 && <QuestDots done={done} active={active} />}
        <span>모의면접 {sessions}번</span>
      </div>
    </a>
  );
}

/** 목표가 둘 이상이면: 회사마다 앞세울 경험 (#/goals/split) */
export function StorySplitEntry({ goals, cards }: { goals: number; cards: number }) {
  return (
    <a href="#/goals/split" className="card card--link ss-entry">
      <Shuffle size={22} aria-hidden />
      <span className="grow">
        <strong>회사마다 앞세울 경험 보기</strong>
        <span className="muted small">{cards ? `경험 카드 ${cards}장을 목표 ${goals}곳에 나눠 봤어요` : `목표 ${goals}곳에 어떤 경험을 꺼낼지 정해 봐요`}</span>
      </span>
      <ChevronRight size={20} />
    </a>
  );
}

export function GoalsPage() {
  const j = useJourney();
  const live = j.goals.filter((g) => !g.archivedAt);
  const archived = j.goals.filter((g) => g.archivedAt);
  return (
    <div className="page">
      <div className="section-head goals-head">
        <h1>목표</h1>
        {j.goals.length > 0 && (
          <a className="btn btn--primary btn--sm" href="#/goal/new">
            + 새 목표
          </a>
        )}
      </div>
      {live.length === 0 ? (
        <div className="empty card">
          <Coach pose="wave" size={110} />
          <h2>어느 회사를 준비하고 있나요?</h2>
          <p className="muted">회사와 직무를 정하면 그 회사에 맞춘 준비 여정이 시작돼요.</p>
          <a className="btn btn--primary" href="#/goal/new">
            {archived.length ? '새 목표 정하기' : '첫 목표 정하기'}
          </a>
        </div>
      ) : (
        <div className="stack">
          {live.map((g) => (
            <GoalRow key={g.id} g={g} />
          ))}
        </div>
      )}
      {live.length >= 2 && <StorySplitEntry goals={live.length} cards={j.cards.length} />}
      {archived.length > 0 && (
        <details className="archived-goals">
          <summary>보관한 목표 {archived.length}개</summary>
          <div className="stack">
            {archived.map((g) => (
              <GoalRow key={g.id} g={g} />
            ))}
          </div>
        </details>
      )}
      <JobPeek />
    </div>
  );
}

export function GoalNewPage() {
  const [, setGoals] = useJourneyGoals();
  const [profile] = useProfile();
  const [form, setForm] = useState({ company: '', role: profile.desiredRoles[0] ?? '', postingText: '', extraNotes: '', interviewDate: '' });
  // 공고 서버가 있으면 공고 목록부터, 없으면 바로 직접 적는 화면
  const [available, setAvailable] = useState<boolean | null>(null);
  const [manual, setManual] = useState(false);
  const [open, setOpen] = useState<AnyJob | null>(null);

  // 공고를 고르면 더 묻지 않고 바로 목표를 만든다 (면접 날짜는 목표 화면에서)
  const fromJob = useGoalFromJob();
  useEffect(() => {
    // 예전 방식으로 공고를 넘겨받아 들어온 경우도 바로 만든다
    const handed = takeHandedJob();
    if (handed) return fromJob(handed);
    void jobsAvailable().then(setAvailable);
  }, []);

  const toManual = () => {
    setManual(true);
    window.scrollTo({ top: 0 });
  };
  const ready = form.company.trim() && form.role.trim();
  const create = () => {
    const goal: Goal = { id: uid(), ...form, company: form.company.trim(), role: form.role.trim(), createdAt: new Date().toISOString() };
    setGoals((list) => [goal, ...list]);
    go(`goal/${goal.id}`);
  };

  if (available === null) return <div className="page narrow" />;

  if (available && !manual) {
    const manualButton = (
      <button className="pick-job card pick-job--manual" onClick={toManual}>
        <span className="pick-job-icon" aria-hidden>
          <PencilLine size={22} />
        </span>
        <span>
          <strong>찾는 공고가 없어요</strong>
          <span className="muted small">회사와 직무를 직접 적을게요</span>
        </span>
        <ChevronRight size={20} />
      </button>
    );
    return (
      <div className="page narrow">
        <h1>새 목표</h1>
        <p className="lead">준비할 공고를 고르면 바로 목표가 만들어져요.</p>
        {manualButton}
        <JobBrowser onOpen={setOpen} initialQuery={profile.desiredRoles[0] ? roleSearch(profile.desiredRoles[0])[0] : ''} />
        <div className="manual-foot">{manualButton}</div>
        {open && <JobSheet job={open} onClose={() => setOpen(null)} action={{ label: '이 공고로 목표 만들기', run: fromJob }} />}
      </div>
    );
  }

  return (
    <div className="page narrow">
      <h1>새 목표</h1>
      <p className="lead">회사와 직무를 적으면 그 회사에 맞춘 준비가 시작돼요.</p>
      {available && (
        <button className="link-btn back-to-jobs" onClick={() => setManual(false)}>
          <ChevronLeft size={18} /> 채용공고 다시 보기
        </button>
      )}

      <div className="card form">
        <div className="grid2">
          <label>
            회사
            <input value={form.company} placeholder="토스" autoFocus onChange={(e) => setForm({ ...form, company: e.target.value })} />
          </label>
          <label>
            직무
            <input value={form.role} placeholder="서버 개발자" onChange={(e) => setForm({ ...form, role: e.target.value })} />
          </label>
        </div>
        <label>
          채용공고 (선택)
          <textarea rows={7} value={form.postingText} placeholder="주요 업무, 자격요건, 우대사항을 그대로 붙여 넣어 주세요" onChange={(e) => setForm({ ...form, postingText: e.target.value })} />
        </label>
        <label>
          알고 있는 면접 질문 (선택)
          <textarea rows={3} value={form.extraNotes} placeholder="한 줄에 하나씩 적어 주세요" onChange={(e) => setForm({ ...form, extraNotes: e.target.value })} />
        </label>
        <label>
          면접 날짜 (정해졌다면)
          <input type="date" value={form.interviewDate} onChange={(e) => setForm({ ...form, interviewDate: e.target.value })} />
        </label>
      </div>
      <button className="btn btn--primary btn--lg" disabled={!ready} onClick={create}>
        여정 시작하기
      </button>
    </div>
  );
}

function useJourneyGoals() {
  const j = useJourney();
  return [j.goals, j.setGoals] as const;
}
