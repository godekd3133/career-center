import { useState } from 'react';
import { CalendarCheck, ChevronRight, Hourglass } from 'lucide-react';
import { docEndedWithoutPass, docResultCheck, docReviewDue, docWait, localDay, waitingDocs, type Goal } from '@cc/core';
import { updateGoals, useGoals } from '../lib/store.ts';
import { Coach } from './Character.tsx';
import { StageCheckSheet } from './StageCheck.tsx';
import '../pages/retro/docReview.css';

/**
 * 서류 결과 기다리기. 지원했다고 표시하면 따로 입력하지 않아도 "결과 기다리는 중"이 된다.
 * - 목표 화면: 발표가 언제쯤인지(출처가 있을 때만), 이날까지 연락이 없으면 정리하기(바꿀 수 있다), 결과 알려 주기
 * - 오늘 화면: 카드 하나만 (돌아보기를 권할 때면 그것을, 아니면 정리하는 날이 가장 가까운 곳)
 */

function patch(id: string, fn: (g: Goal) => Partial<Goal>) {
  updateGoals((list) => list.map((g) => (g.id === id ? { ...g, ...fn(g) } : g)));
}

const skipReview = (id: string) => patch(id, (g) => ({ docReview: { ...g.docReview, skipped: true } }));

/** 목표 화면에 붙는 카드 */
export function DocWaitCard({ goal }: { goal: Goal }) {
  const [asking, setAsking] = useState<Goal | null>(null);
  // 답하는 동안 목표가 바뀌어도(보관 등) 창은 닫을 때까지 그대로 둔다
  const sheet = asking && <StageCheckSheet check={docResultCheck(asking)} goal={goal} onClose={() => setAsking(null)} />;
  return (
    <>
      <DocWaitBody goal={goal} onAsk={() => setAsking(goal)} />
      {sheet}
    </>
  );
}

function DocWaitBody({ goal, onAsk }: { goal: Goal; onAsk: () => void }) {
  const [editing, setEditing] = useState(false);
  const w = docWait(goal);
  if (!w) {
    if (!docEndedWithoutPass(goal) || goal.docReview?.skipped) return null;
    const done = !!goal.docReview?.review;
    return (
      <div className="docwait-card docwait-card--ended">
        <Coach pose="wave" size={52} />
        <div className="docwait-main">
          <strong>{done ? '서류 돌아보기를 정리해 뒀어요' : goal.application?.noNews ? '연락 없이 끝났어요' : '이번 서류는 아쉽게 됐어요'}</strong>
          <p className="small muted">{done ? '다음 공고에서 바꿀 것 하나를 담아 뒀어요.' : '공고와 낸 서류를 나란히 놓고 다음에 바꿀 것 하나를 찾아봐요.'}</p>
        </div>
        <a className="btn btn--primary btn--sm" href={`#/goal/${goal.id}/doc-review`}>
          {done ? '다시 보기' : '돌아보기'}
        </a>
      </div>
    );
  }
  return (
    <div className="docwait-card">
      <div className="docwait-head">
        <span className="docwait-icon" aria-hidden>
          <Hourglass size={20} />
        </span>
        <div className="docwait-main">
          <strong>결과 기다리는 중이에요</strong>
          <span className="small muted">{w.daysWaited ? `낸 지 ${w.daysWaited}일째` : '오늘 냈어요'}</span>
        </div>
      </div>
      {w.hints.map((h) => (
        <p key={h.line} className="docwait-hint small">
          {h.line}
        </p>
      ))}
      <div className="docwait-close">
        <CalendarCheck size={16} aria-hidden />
        {editing ? (
          <label className="docwait-date small">
            <span>이날까지 기다릴게요</span>
            <input
              type="date"
              value={w.closeBy}
              min={localDay()}
              onChange={(e) => {
                const v = e.target.value;
                if (v) patch(goal.id, (g) => ({ application: { ...g.application!, closeBy: v } }));
              }}
              aria-label="정리하는 날"
            />
            <button className="link-btn small" onClick={() => setEditing(false)}>
              다 했어요
            </button>
          </label>
        ) : (
          <span className="small">
            {w.closeLine}{' '}
            <button className="link-btn small" onClick={() => setEditing(true)}>
              날짜 바꾸기
            </button>
          </span>
        )}
      </div>
      <button className="btn btn--sm docwait-tell" onClick={onAsk}>
        결과 알려 주기
      </button>
    </div>
  );
}

/** 오늘 화면에 붙는 작은 카드 하나 */
export function TodayDocCard() {
  const [goals] = useGoals();
  const [asking, setAsking] = useState<Goal | null>(null);
  const live = asking && goals.find((g) => g.id === asking.id);
  return (
    <>
      <TodayDocBody goals={goals} onAsk={setAsking} />
      {asking && live && <StageCheckSheet check={docResultCheck(asking)} goal={live} onClose={() => setAsking(null)} />}
    </>
  );
}

function TodayDocBody({ goals, onAsk }: { goals: Goal[]; onAsk: (g: Goal) => void }) {
  const review = goals.find((g) => docReviewDue(g));
  const waiting = waitingDocs(goals);
  if (review)
    return (
      <section className="docwait-today docwait-today--review" aria-label="떨어진 서류 돌아보기">
        <Coach pose="wave" size={52} />
        <div className="docwait-main">
          <strong>{review.company} 서류, 같이 돌아볼까요?</strong>
          <p className="small muted">떨어진 이유는 회사만 알아요. 공고와 비교해서 다음에 바꿀 것 하나만 찾아봐요.</p>
          <div className="row">
            <a className="btn btn--primary btn--sm" href={`#/goal/${review.id}/doc-review`}>
              돌아보기 <ChevronRight size={16} />
            </a>
            <button className="btn btn--ghost btn--sm" onClick={() => skipReview(review.id)}>
              괜찮아요
            </button>
          </div>
        </div>
      </section>
    );
  const w = waiting[0];
  const goal = w && goals.find((g) => g.id === w.goalId);
  if (!w || !goal) return null;
  const more = waiting.length > 1 ? ` 외 ${waiting.length - 1}곳` : '';
  return (
    <section className="docwait-today" aria-label="서류 결과 기다리는 중">
      <span className="docwait-icon" aria-hidden>
        <Hourglass size={20} />
      </span>
      <div className="docwait-main">
        <strong>
          {w.company}
          {more} 결과 기다리는 중
        </strong>
        <span className="small muted">{w.hints[0]?.line ?? `${w.closeLine}.`}</span>
        {w.hints[0] && <span className="small muted">{w.closeLine}.</span>}
      </div>
      <button className="btn btn--sm" onClick={() => onAsk(goal)}>
        결과 알려 주기
      </button>
    </section>
  );
}
