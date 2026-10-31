import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { companyName, daysUntil, filled, roleTitle, type Goal, type JobPosting } from '@cc/core';
import { CompanyMark, JobBrowser, JobRow, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { handOffJob, jobDetail, jobsAvailable, takeHandedJob, useRecommended } from '../lib/jobs.ts';
import { uid, useProfile } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';
import { Dialog } from '../components/Dialog.tsx';

/** 목표 화면 아래: 나에게 맞는 공고 몇 개 */
function JobPeek() {
  const j = useJourney();
  const rec = useRecommended(j.profile, j.goals);
  const [open, setOpen] = useState<AnyJob | null>(null);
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
          action={{
            label: '목표로 만들기',
            run: (job) => {
              handOffJob(job);
              go('goal/new');
            },
          }}
        />
      )}
    </section>
  );
}

export function GoalsPage() {
  const j = useJourney();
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
      {j.goals.length === 0 ? (
        <div className="empty card">
          <Coach pose="wave" size={110} />
          <h2>어느 회사를 준비하고 있나요?</h2>
          <p className="muted">회사와 직무를 정하면 그 회사에 맞춘 준비 여정이 시작돼요.</p>
          <a className="btn btn--primary" href="#/goal/new">
            첫 목표 정하기
          </a>
        </div>
      ) : (
        <div className="stack">
          {j.goals.map((g) => {
            const qs = j.quests.filter((q) => q.goalId === g.id);
            const done = qs.filter((q) => q.status === 'done').length;
            const active = qs.filter((q) => q.status === 'accepted').length;
            const sessions = j.sessions.filter((s) => s.goalId === g.id && s.answers.length).length;
            const dday = g.interviewDate ? daysUntil(g.interviewDate) : null;
            return (
              <a key={g.id} href={`#/goal/${g.id}`} className="card card--link goal-row">
                <CompanyMark company={g.company} size={48} url={g.posting?.url} />
                <div className="grow">
                  <strong className="goal-name">{g.company}</strong>
                  <div className="muted">{g.role}</div>
                </div>
                <div className="goal-facts small">
                  {dday !== null && <span className="dday">{dday > 0 ? `D-${dday}` : dday === 0 ? 'D-Day' : '면접 끝'}</span>}
                  <span>과제 {done}개 끝, {active}개 진행 중</span>
                  <span>모의면접 {sessions}번</span>
                </div>
              </a>
            );
          })}
        </div>
      )}
      <JobPeek />
    </div>
  );
}

export function GoalNewPage() {
  const [, setGoals] = useJourneyGoals();
  const [profile] = useProfile();
  const [form, setForm] = useState({ company: '', role: profile.desiredRoles[0] ?? '', postingText: '', extraNotes: '', interviewDate: '' });
  const [posting, setPosting] = useState<Goal['posting']>();
  const [available, setAvailable] = useState(false);
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState<AnyJob | null>(null);

  const [noBody, setNoBody] = useState(false);
  const postingRef = useRef<HTMLTextAreaElement>(null);
  const fill = (j: JobPosting) => {
    // 직무는 [신입] 같은 앞 꼬리표를 떼고 넣는다 (질문과 화면 제목에 따라가지 않게)
    setForm((f) => ({ ...f, company: companyName(j.company), role: roleTitle(j.role), postingText: j.postingText }));
    setPosting({ source: j.source, url: j.url, deadline: j.deadline, location: filled(j.location) || undefined });
    setNoBody(!j.hasDetail);
    setOpen(null);
    setPicking(false);
    // 상세에 자격요건이 더 있으면 채운다
    void jobDetail(j.id).then((d) => {
      if (d?.hasDetail && d.postingText.length > j.postingText.length) {
        setForm((f) => (f.postingText === j.postingText ? { ...f, postingText: d.postingText } : f));
        setNoBody(false);
      }
    });
  };

  useEffect(() => {
    // 공고 화면에서 "이 공고로 목표 만들기"를 눌러 들어온 경우
    const handed = takeHandedJob();
    if (handed) fill(handed);
    void jobsAvailable().then(setAvailable);
  }, []);

  const ready = form.company.trim() && form.role.trim();
  const create = () => {
    const goal: Goal = { id: uid(), ...form, company: form.company.trim(), role: form.role.trim(), createdAt: new Date().toISOString(), posting };
    setGoals((list) => [goal, ...list]);
    go(`goal/${goal.id}`);
  };
  return (
    <div className="page narrow">
      <h1>새 목표</h1>
      <p className="lead">지원하려는 회사와 직무를 알려 주세요. 공고가 있으면 꼭 필요한 요건까지 정확히 짚을 수 있어요.</p>

      {available && !posting && (
        <button className="pick-job card" onClick={() => setPicking(true)}>
          <span className="pick-job-icon" aria-hidden>
            <Search size={22} />
          </span>
          <span>
            <strong>채용공고에서 고르기</strong>
            <span className="muted small">나에게 맞는 공고나 원하는 회사를 찾아 바로 채워요</span>
          </span>
          <ChevronRight size={20} />
        </button>
      )}
      {picking && (
        <Dialog backdrop="picker-wrap" className="picker" label="채용공고 고르기" onClose={() => setPicking(false)}>
          <div className="picker-head">
            <h2>채용공고 고르기</h2>
            <button className="sheet-x" onClick={() => setPicking(false)} aria-label="닫기">
              <X size={22} />
            </button>
          </div>
          <JobBrowser onOpen={setOpen} initialQuery={profile.desiredRoles[0] ?? ''} />
        </Dialog>
      )}
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={{ label: '이 공고 고르기', run: fill }} />}

      {posting && (
        <div className="note picked">
          <span>
            {posting.source}에서 고른 공고예요.{posting.deadline && ` ${posting.deadline}에 마감해요.`}{' '}
            <a href={posting.url} target="_blank" rel="noreferrer">
              원문 보기
            </a>
          </span>
          {available && (
            <button className="link-btn" onClick={() => setPicking(true)}>
              다시 고르기
            </button>
          )}
        </div>
      )}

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
          {noBody && posting && !form.postingText.trim() && (
            <span className="paste-hint">
              <span>
                이 공고는 본문을 가져오지 못했어요. 원문에서 주요 업무와 자격요건을 복사해 붙여 넣으면, 꼭 필요한 요건을 정확히 짚어 드려요.
              </span>
              <a
                className="btn btn--sm"
                href={posting.url}
                target="_blank"
                rel="noreferrer"
                onClick={() => setTimeout(() => postingRef.current?.focus(), 300)}
              >
                원문 열기
              </a>
            </span>
          )}
          <textarea ref={postingRef} rows={7} value={form.postingText} placeholder="주요 업무, 자격요건, 우대사항을 그대로 붙여 넣어 주세요" onChange={(e) => setForm({ ...form, postingText: e.target.value })} />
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
