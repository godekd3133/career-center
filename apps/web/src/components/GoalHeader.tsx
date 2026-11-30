import { ArrowLeft, Check } from 'lucide-react';
import { daysUntil, deadlineGuide, docWait, eventName, localDay, type Debrief, type Goal } from '@cc/core';
import { STAGES, type StageKey, type StageProgress } from '../lib/journey.ts';
import { GoalMenu } from '../pages/goal/GoalMenu.tsx';
import '../goalHeader.css';

/** 머리에 크게 띄우는 날짜 상태. big이 없으면 글만 보여 준다 */
export interface GoalWhen {
  /** 큰 글자 위의 한 줄 ("면접까지", "결과 기다리는 중") */
  label: string;
  /** 큰 글자 ("D-3", "D-Day", "5일째") */
  big?: string;
  /** 아래 작은 줄 (날짜, 할 일) */
  sub?: string;
  tone: 'calm' | 'soon' | 'today' | 'wait' | 'done';
  /** 누르면 열 단계 */
  stage?: StageKey;
}

const md = (day: string) => {
  const [, m, d] = day.slice(0, 10).split('-').map(Number);
  return `${m}월 ${d}일`;
};

/**
 * 면접(없으면 서류 마감, 그것도 없으면 다음 전형 일정)까지 며칠인지, 면접이 지났으면 지금 어떤 상태인지.
 * 상태 이름은 면접 복기(InterviewDay)와 서류 기다리기(DocWait)의 것을 그대로 쓴다
 */
export function goalWhen(goal: Goal, today = new Date()): GoalWhen | null {
  const debriefs = [...(goal.debriefs ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  const round = goal.interviewRound && goal.interviewRound !== '서류' && goal.interviewRound !== '인적성' ? goal.interviewRound : '면접';
  if (goal.interviewDate) {
    const left = daysUntil(goal.interviewDate, today);
    const at = `${md(goal.interviewDate)}${goal.interviewTime ? ` ${goal.interviewTime}` : ''}`;
    if (left > 0) return { label: `${round}까지`, big: `D-${left}`, sub: at, tone: left <= 3 ? 'soon' : 'calm', stage: 'interview' };
    if (left === 0) return { label: `오늘 ${round}이에요`, big: 'D-Day', sub: at, tone: 'today', stage: 'interview' };
    // 면접 날짜가 지났다: 그 면접을 복기했는지, 결과는 어떤지
    const after = debriefs.find((d) => d.date >= goal.interviewDate);
    if (!after) return { label: '면접 보고 왔어요', sub: '받은 질문을 적어 두면 다시 연습할 수 있어요', tone: 'done', stage: 'interview' };
    return outcomeWhen(after, today);
  }
  if (goal.interviewTbd) return { label: `${round} 날짜를 기다려요`, sub: '정해지면 넣어 주세요', tone: 'wait', stage: 'interview' };
  // 지난 면접을 복기했고 다음 면접은 아직이면 그 결과를 보여 준다
  if (debriefs[0]) return outcomeWhen(debriefs[0], today);
  const wait = docWait(goal, today);
  if (wait) return { label: '결과 기다리는 중', big: `${wait.daysWaited}일째`, sub: '서류를 냈어요', tone: 'wait' };
  const deadline = deadlineGuide(goal, today);
  if (deadline && goal.posting?.deadline) {
    const at = md(goal.posting.deadline);
    if (deadline.daysLeft > 0) return { label: '서류 마감까지', big: `D-${deadline.daysLeft}`, sub: at, tone: deadline.daysLeft <= 2 ? 'soon' : 'calm' };
    if (deadline.daysLeft === 0) return { label: '오늘 서류 마감이에요', big: 'D-Day', sub: at, tone: 'today' };
    return { label: '서류 마감이 지났어요', sub: '냈다면 지원했다고 표시해 주세요', tone: 'done' };
  }
  // 면접과 마감이 없으면 다음 전형 일정
  const from = localDay(today);
  const next = [...(goal.schedule ?? [])].filter((e) => e.date >= from).sort((a, b) => a.date.localeCompare(b.date))[0];
  if (next) {
    const left = daysUntil(next.date, today);
    return { label: left === 0 ? `오늘 ${eventName(next)}` : `${eventName(next)}까지`, big: left === 0 ? 'D-Day' : `D-${left}`, sub: md(next.date), tone: left === 0 ? 'today' : left <= 3 ? 'soon' : 'calm', stage: 'interview' };
  }
  return null;
}

function outcomeWhen({ outcome, date, final }: Debrief, today: Date): GoalWhen {
  if (outcome === 'pass') return { label: '붙었어요', sub: final ? '이 공고의 마지막 전형까지 마쳤어요' : '다음 면접 날짜가 나오면 넣어 주세요', tone: 'done', stage: 'interview' };
  if (outcome === 'fail') return { label: '떨어졌어요', sub: '받은 질문은 다음 면접 연습에 남아 있어요', tone: 'done', stage: 'interview' };
  const waited = Math.max(0, -daysUntil(date, today));
  return { label: '결과 기다리는 중', big: `${waited}일째`, sub: `${md(date)} 면접을 봤어요`, tone: 'wait', stage: 'interview' };
}

/**
 * 목표 화면 머리: 회사 이름(화면 제목은 여기 한 번), 5단계 중 어디인지, 면접이나 마감까지 며칠인지.
 * 칸을 누르면 그 단계 페이지를 연다. shown은 지금 펼쳐 보고 있는 단계 (밑줄로 표시)
 */
export function GoalHeader({ goal, now, progress, shown, onPick }: { goal: Goal; now: StageKey; progress: Record<StageKey, StageProgress>; shown?: StageKey | null; onPick: (key: StageKey) => void }) {
  const nowIdx = STAGES.findIndex((s) => s.key === now);
  // 면접까지 보고 왔으면 다섯 칸이 모두 지난 칸이다
  const allDone = now === 'interview' && progress.interview === 'done';
  const when = goalWhen(goal);
  const doneCount = allDone ? STAGES.length : nowIdx;
  return (
    <header className="gh">
      <div className="gh-top">
        <a href="#/goals" className="back small gh-back">
          <ArrowLeft size={16} /> 목표
        </a>
        <GoalMenu goal={goal} />
      </div>
      <div className="gh-main">
        <div className="gh-title">
          <h1>{goal.company}</h1>
          <span className="muted">{goal.role}</span>
        </div>
        {when && (
          <button type="button" className={`gh-when gh-when--${when.tone}`} onClick={when.stage ? () => onPick(when.stage!) : undefined} disabled={!when.stage}>
            <span className="gh-when-label">{when.label}</span>
            {when.big && <strong className="gh-when-big">{when.big}</strong>}
            {when.sub && <span className="gh-when-sub">{when.sub}</span>}
          </button>
        )}
      </div>
      <div className="gh-steps">
        <div className="gh-count small">
          <span>{allDone ? '다섯 단계를 모두 지나왔어요' : `다섯 단계 중 ${doneCount}단계를 지나왔어요`}</span>
          <span className="gh-count-hint muted">눌러서 단계별로 봐요</span>
        </div>
        <ol className="gh-bar" aria-label="목표 여정">
          {STAGES.map((s, i) => {
            const state = allDone || i < nowIdx ? 'past' : i === nowIdx ? 'now' : 'next';
            const isShown = shown === s.key;
            return (
              <li key={s.key} className={`gh-seg gh-seg--${state} ${isShown ? 'gh-seg--shown' : ''}`} style={{ '--i': i } as React.CSSProperties}>
                <button
                  type="button"
                  onClick={() => onPick(s.key)}
                  aria-current={isShown ? 'page' : state === 'now' ? 'step' : undefined}
                  aria-label={`${i + 1}단계 ${s.title}${state === 'past' ? ', 지나온 단계' : state === 'now' ? ', 지금 단계' : ''}`}
                >
                  <span className="gh-seg-fill" aria-hidden>
                    {state === 'past' && <Check size={12} strokeWidth={3.5} />}
                  </span>
                  <span className="gh-seg-name">{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </header>
  );
}
