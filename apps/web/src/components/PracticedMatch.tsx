import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { addQueued, debriefPracticedMatch, practicedLine, PRACTICE_SOURCE_LABEL, queuedPracticeQuestions, unpracticedToQueue, type Debrief, type Goal, type InterviewQuestion } from '@cc/core';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { toast } from '../lib/celebrate.ts';
import { CountUp } from './CountUp.tsx';
import '../afterInterview.css';

/** "2026-11-01" → "11월 1일" */
export const monthDay = (day: string) => {
  const [, m, d] = day.split('-').map(Number);
  return m && d ? `${m}월 ${d}일` : day;
};

const clip = (t: string, max = 110) => (t.length > max ? `${t.slice(0, max).trim()}…` : t);

/** 이 목표로 질문 몇 개짜리 모의면접을 바로 시작한다. 회사 알아보기가 없으면 시작하지 못한다 */
export function startGoalPractice(goal: Goal, questions: InterviewQuestion[], provider: Parameters<typeof saveSession>[0]['provider']): boolean {
  if (!goal.research || !questions.length) return false;
  const id = uid();
  saveSession({
    id,
    createdAt: new Date().toISOString(),
    provider,
    target: { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes: goal.extraNotes, interviewType: 'mixed', questionCount: questions.length },
    insight: goal.research,
    questions,
    answers: [],
    status: 'in-progress',
    goalId: goal.id,
  });
  go(`interview/${id}`);
  return true;
}

/**
 * 복기 아래: 받은 질문을 이 목표로 미리 연습한 질문과 짝지어 보여 준다.
 * 그때 내 답과 다시 답한 답으로 잇고, 연습 안 한 질문은 다음 연습에 넣는다.
 */
export function PracticedMatch({ goal, debrief, update }: { goal: Goal; debrief: Debrief; update: (patch: Partial<Goal>) => void }) {
  const j = useJourney();
  const [settings] = useSettings();
  const [open, setOpen] = useState(false);
  const match = useMemo(() => debriefPracticedMatch(goal, debrief, j.sessions), [goal, debrief, j.sessions]);
  if (!match.total) return null;
  const unpracticed = unpracticedToQueue(goal, debrief, match);
  const queued = goal.queuedQuestions ?? [];
  const allQueued = unpracticed.every((u) => queued.some((q) => q.text === u.text));
  const ready = queuedPracticeQuestions(goal, j.sessions).filter((q) => unpracticed.some((u) => u.text === q.text));
  const pct = Math.round((match.practicedCount / match.total) * 100);

  const queue = () => {
    update({ queuedQuestions: addQueued(goal.queuedQuestions, unpracticed) });
    toast(`질문 ${unpracticed.length}개를 다음 연습에 넣었어요`, '3분 면접과 모의면접에서 물어볼게요');
  };

  return (
    <div className="pm">
      <button className="pm-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="pm-count" aria-hidden>
          <strong>
            <CountUp value={match.practicedCount} />
          </strong>
          <small>/{match.total}</small>
        </span>
        <span className="pm-line">
          <strong>{practicedLine(match)}</strong>
          <span className="pm-bar" aria-hidden>
            <i style={{ width: `${pct}%` }} />
          </span>
        </span>
        <ChevronDown size={18} className={`pm-chev ${open ? 'on' : ''}`} />
      </button>
      {open && (
        <ul className="pm-list">
          {match.pairs.map((p, k) => (
            <li key={`${k}-${p.received}`} className={p.practiced ? 'pm-pair pm-pair--did' : 'pm-pair'}>
              <div className="pm-q">{p.received}</div>
              {p.practiced ? (
                <>
                  <div className="pm-tag">
                    {monthDay(p.practiced.day)} {PRACTICE_SOURCE_LABEL[p.practiced.source]}에서 미리 연습했어요
                  </div>
                  {p.practiced.text.replace(/\s/g, '') !== p.received.replace(/\s/g, '') && <div className="pm-was small muted">연습한 질문: {p.practiced.text}</div>}
                  <blockquote className="pm-ans">
                    <span className="pm-ans-label">그때 내 답</span>
                    {clip(p.practiced.firstAnswer)}
                  </blockquote>
                  {p.practiced.retryAnswer && (
                    <blockquote className="pm-ans pm-ans--retry">
                      <span className="pm-ans-label">다시 한 답</span>
                      {clip(p.practiced.retryAnswer)}
                    </blockquote>
                  )}
                  <a className="link-btn small" href={`#/report/${p.practiced.sessionId}`}>
                    그때 연습 기록 보기
                  </a>
                </>
              ) : (
                <div className="pm-tag pm-tag--new">이번에 처음 받은 질문</div>
              )}
            </li>
          ))}
        </ul>
      )}
      {unpracticed.length > 0 &&
        (!allQueued ? (
          <button className="btn btn--sm" onClick={queue}>
            연습 안 한 질문 {unpracticed.length}개 다음 연습에 넣기
          </button>
        ) : ready.length > 0 && goal.research ? (
          <button className="btn btn--sm" onClick={() => startGoalPractice(goal, ready, settings.provider)}>
            넣어 둔 질문 {ready.length}개 지금 답해 보기
          </button>
        ) : null)}
    </div>
  );
}

/**
 * 다른 지원에서 가져온 질문이 이 목표에 있으면, 바로 답해 보는 줄. 이미 답한 질문은 빠진다.
 * 이 목표의 복기 화면이나 연습 화면 어디에 둬도 된다.
 */
export function QueuedPractice({ goal }: { goal: Goal }) {
  const j = useJourney();
  const [settings] = useSettings();
  const carried = queuedPracticeQuestions(goal, j.sessions).filter((q) => (goal.queuedQuestions ?? []).some((x) => x.from === 'carried' && x.text === q.text));
  if (!carried.length || !goal.research) return null;
  const from = [...new Set((goal.queuedQuestions ?? []).filter((x) => x.from === 'carried').map((x) => x.company))];
  return (
    <div className="pm pm--carried">
      <p className="small">
        {from.join(', ')} 면접에서 받은 질문 {carried.length}개를 가져와 뒀어요. {goal.company} 면접 전에 답해 봐요.
      </p>
      <button className="btn btn--sm" onClick={() => startGoalPractice(goal, carried, settings.provider)}>
        가져온 질문 답해 보기
      </button>
    </div>
  );
}
