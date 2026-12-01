import { useState } from 'react';
import { ChevronRight, Clock, ShieldQuestion } from 'lucide-react';
import { companyName, daysUntil, experienceReason, isWaitingDoc, nearestSavedDeadline, toughReady, WAITING_PREP_LABEL, waitingPrepTopic, type Goal, type WaitingPrepTopic } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { useSavedJobs } from '../lib/store.ts';
import { useGoalFromJob } from '../lib/goalFromJob.ts';
import { JobSheet, type AnyJob } from './Jobs.tsx';
import '../deadline.css';
import { kv } from '../lib/kv.ts';

/** 면접이 잡혔거나 날짜를 기다리는 목표가 있는지 (오늘 이후 면접, 날짜 미정, 전형 일정의 면접) */
function interviewAhead(goals: Goal[]): boolean {
  return goals.some(
    (g) => !g.archivedAt && ((!!g.interviewDate && daysUntil(g.interviewDate) >= 0) || !!g.interviewTbd || (g.schedule ?? []).some((e) => e.kind.includes('면접') && daysUntil(e.date) >= 0)),
  );
}

/** 이미 받아 둔 곤란한 질문(ToughQuestions가 이 기기에 둔 것)에 공백기나 계약 만료가 있는지 */
function savedToughTopic(): WaitingPrepTopic | null {
  try {
    const all = JSON.parse(kv.getItem('cc.tough.v1') || '{}') as Record<string, { questions?: { kind?: string }[] }>;
    const kinds = new Set(Object.values(all).flatMap((s) => (s.questions ?? []).map((q) => q.kind)));
    const gap = kinds.has('gap');
    const contract = kinds.has('contract-end');
    return gap && contract ? 'both' : gap ? 'gap' : contract ? 'contract-end' : null;
  } catch {
    return null;
  }
}

/**
 * 오늘 화면의 "기다리는 동안": 서류를 내고 결과를 기다리는데 면접은 아직 안 잡혔을 때만.
 * 많아야 두 줄: 마감이 가장 가까운 저장한 공고(시각과 살릴 수 있는 경험), 내 이력에서 나올 공백기나 계약 만료 질문.
 * 둘 다 없으면 그리지 않는다. 할 일로 시키지 않고, 볼 만한 것만 놓아 둔다.
 */
export function WhileWaiting() {
  const j = useJourney();
  const [saved] = useSavedJobs();
  const [open, setOpen] = useState<AnyJob | null>(null);
  const toGoal = useGoalFromJob();
  if (!j.goals.some(isWaitingDoc) || interviewAhead(j.goals)) return null;
  const near = nearestSavedDeadline(saved, j.goals);
  const exp = near ? experienceReason(near.job, j.profile.experiences) : null;
  const topic = toughReady(j.profile) ? (waitingPrepTopic(j.profile) ?? savedToughTopic()) : null;
  if (!near && !topic) return null;
  return (
    <section className="card while-waiting" aria-label="기다리는 동안">
      <h2>기다리는 동안</h2>
      <ul>
        {near && (
          <li>
            <button onClick={() => setOpen(near.job)}>
              <Clock size={20} className="ww-icon" aria-hidden />
              <span className="ww-body">
                <strong>
                  {companyName(near.job.company)} {near.job.role}
                </strong>
                <span className="small muted">
                  저장한 공고, {near.label}
                  {exp ? `. ${exp}` : ''}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          </li>
        )}
        {topic && (
          <li>
            <a href="#/practice">
              <ShieldQuestion size={20} className="ww-icon" aria-hidden />
              <span className="ww-body">
                <strong>{WAITING_PREP_LABEL[topic]} 질문 답 다듬기</strong>
                <span className="small muted">생각날 때 한 문장씩 고쳐 둬도 돼요</span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </a>
          </li>
        )}
      </ul>
      {open && <JobSheet job={open} onClose={() => setOpen(null)} action={{ label: '목표로 만들기', run: toGoal }} />}
    </section>
  );
}
