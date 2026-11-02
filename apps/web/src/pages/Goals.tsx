import { useEffect, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { daysUntil, type Goal } from '@cc/core';
import { CompanyMark, JobBrowser, JobRow, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { jobsAvailable, takeHandedJob, useRecommended } from '../lib/jobs.ts';
import { uid, useProfile } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';
import { Dialog, DialogCloseButton } from '../components/Dialog.tsx';
import { useGoalFromJob } from '../lib/goalFromJob.ts';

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

function GoalRow({ g }: { g: Goal }) {
  const j = useJourney();
  const qs = j.quests.filter((q) => q.goalId === g.id);
  const done = qs.filter((q) => q.status === 'done').length;
  const active = qs.filter((q) => q.status === 'accepted').length;
  const sessions = j.sessions.filter((s) => s.goalId === g.id && s.answers.length).length;
  const dday = g.interviewDate ? daysUntil(g.interviewDate) : null;
  return (
    <a href={`#/goal/${g.id}`} className={`card card--link goal-row ${g.archivedAt ? 'is-archived' : ''}`}>
      <CompanyMark company={g.company} size={48} url={g.posting?.url} />
      <div className="grow">
        <strong className="goal-name">{g.company}</strong>
        <div className="muted">{g.role}</div>
      </div>
      <div className="goal-facts small">
        {!g.archivedAt && dday !== null && <span className="dday">{dday > 0 ? `D-${dday}` : dday === 0 ? 'D-Day' : '면접 끝'}</span>}
        <span>과제 {done}개 끝, {active}개 진행 중</span>
        <span>모의면접 {sessions}번</span>
      </div>
    </a>
  );
}

export function GoalsPage() {
  const j = useJourney();
  const live = j.goals.filter((g) => !g.archivedAt);
  const archived = j.goals.filter((g) => g.archivedAt);
  return (
    <div className="page">
      <div className="section-head">
        <h1>목표</h1>
        {j.goals.length > 0 && (
          <a className="btn btn--primary" href="#/goal/new">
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
  const [available, setAvailable] = useState(false);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<AnyJob | null>(null);

  // 공고를 고르면 더 묻지 않고 바로 목표를 만든다 (면접 날짜는 목표 화면에서)
  const fromJob = useGoalFromJob();
  useEffect(() => {
    // 예전 방식으로 공고를 넘겨받아 들어온 경우도 바로 만든다
    const handed = takeHandedJob();
    if (handed) return fromJob(handed);
    void jobsAvailable().then(setAvailable);
  }, []);

  const ready = form.company.trim() && form.role.trim();
  const create = () => {
    const goal: Goal = { id: uid(), ...form, company: form.company.trim(), role: form.role.trim(), createdAt: new Date().toISOString() };
    setGoals((list) => [goal, ...list]);
    go(`goal/${goal.id}`);
  };
  return (
    <div className="page narrow">
      <h1>새 목표</h1>
      <p className="lead">{available ? '채용공고를 고르면 바로 목표가 만들어져요.' : '회사와 직무를 적으면 그 회사에 맞춘 준비가 시작돼요.'}</p>

      {available && (
        <button className="pick-job card" onClick={() => setPicking(true)}>
          <span className="pick-job-icon" aria-hidden>
            <Search size={22} />
          </span>
          <span>
            <strong>채용공고에서 고르기</strong>
            <span className="muted small">나에게 맞는 공고부터 보여 드려요</span>
          </span>
          <ChevronRight size={20} />
        </button>
      )}
      {picking && (
        <Dialog backdrop="picker-wrap" className="picker" label="채용공고 고르기" onClose={() => setPicking(false)}>
          <div className="picker-head">
            <h2>채용공고 고르기</h2>
            <DialogCloseButton className="sheet-x">
              <X size={22} />
            </DialogCloseButton>
          </div>
          <JobBrowser onOpen={setOpen} initialQuery={profile.desiredRoles[0] ?? ''} />
        </Dialog>
      )}
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={{ label: '이 공고로 목표 만들기', run: fromJob }} />}

      {available && <p className="muted small or-line">공고가 없다면 직접 적어 주세요</p>}

      <div className="card form">
        <div className="grid2">
          <label>
            회사
            <input value={form.company} placeholder="토스" onChange={(e) => setForm({ ...form, company: e.target.value })} />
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
