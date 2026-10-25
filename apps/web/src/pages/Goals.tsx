import { useState } from 'react';
import type { Goal } from '@cc/core';
import { uid, useProfile } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { Coach } from '../components/Character.tsx';

export function GoalsPage() {
  const j = useJourney();
  return (
    <div className="page">
      <div className="section-head">
        <h1>목표</h1>
        <a className="btn btn--primary" href="#/goal/new">
          + 새 목표
        </a>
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
            const dday = g.interviewDate ? Math.ceil((Date.parse(g.interviewDate) - Date.now()) / 86400000) : null;
            return (
              <a key={g.id} href={`#/goal/${g.id}`} className="card card--link goal-row">
                <div>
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
    </div>
  );
}

export function GoalNewPage() {
  const [, setGoals] = useJourneyGoals();
  const [profile] = useProfile();
  const [form, setForm] = useState({ company: '', role: profile.desiredRoles[0] ?? '', postingText: '', extraNotes: '', interviewDate: '' });
  const ready = form.company.trim() && form.role.trim();
  const create = () => {
    const goal: Goal = { id: uid(), ...form, company: form.company.trim(), role: form.role.trim(), createdAt: new Date().toISOString() };
    setGoals((list) => [goal, ...list]);
    go(`goal/${goal.id}`);
  };
  return (
    <div className="page narrow">
      <h1>새 목표</h1>
      <p className="lead">지원하려는 회사와 직무를 알려 주세요. 공고를 붙여 넣으면 꼭 필요한 요건을 정확히 짚을 수 있어요.</p>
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
