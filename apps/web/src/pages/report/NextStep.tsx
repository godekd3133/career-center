import { useEffect, useState } from 'react';
import { aptitudeDrillHref, kindOfWeakness, nextOneTip, practiceQuestFor, sessionWeaknesses, soloPracticeDone, weaknessQuestion, PRACTICE_GOAL_ID, type InterviewSession, type NextOne } from '@cc/core';
import { uid } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { go } from '../../lib/router.ts';
import { useStartPractice } from '../Practice.tsx';
import { ExperienceLoop } from './ExperienceLoop.tsx';

/** 결과 맨 위 다시 답하기를 여는 주 버튼. 다시 답한 적 없는 약한 질문이 있을 때만 */
type RetryAction = { n: number; voice: boolean; open: () => void };

export function NextStep({ session, onUpdate, nextOne, retry = null }: { session: InterviewSession; onUpdate: (s: InterviewSession) => void; nextOne: NextOne | null; retry?: RetryAction | null }) {
  const j = useJourney();
  const startPractice = useStartPractice();
  const [added, setAdded] = useState<string[]>([]);
  const items = sessionWeaknesses(session, j.weakness).slice(0, 3);
  const goalId = session.goalId;
  // 목표 없이 본 연습이면 목표 없는 연습 과제로 담는다. 연습 탭과 오늘 할 일에 뜬다
  const questGoal = goalId ?? PRACTICE_GOAL_ID;
  const has = (key: string) => added.includes(key) || j.quests.some((q) => q.goalId === questGoal && q.weaknessKey === key && q.status !== 'dropped');
  const add = (key: string) => {
    const p = practiceQuestFor(j.weakness[key]);
    j.setQuests((list) => [...list, { id: uid(), goalId: questGoal, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
    setAdded((x) => [...x, key]);
    toast(goalId ? '준비 과제로 담았어요' : '연습 과제로 담았어요', goalId ? `${session.target.company} 목표에서 이어서 할 수 있어요` : '오늘 할 일과 연습 탭에 띄워 둘게요');
  };
  // 담아 둔 연습 과제는 이 면접에서 그 약점이 다시 나오지 않으면 끝난다 (목표 과제는 목표 화면이 맡는다)
  useEffect(() => {
    if (session.status !== 'completed') return;
    const done = soloPracticeDone(j.quests, session);
    if (!done.length) return;
    const at = new Date().toISOString();
    j.setQuests((list) => list.map((q) => (done.some((d) => d.id === q.id) ? { ...q, status: 'done', doneAt: at, submission: { kind: 'practice', sessionId: session.id } } : q)));
    toast('연습 과제를 끝냈어요', done.length > 1 ? `${done[0].target} 외 ${done.length - 1}개가 이번엔 나오지 않았어요` : `이번 면접에서 ${done[0].target}, 다시 나오지 않았어요`);
  }, [session.id, session.status]);
  const top = items[0];
  const again = () => {
    if (!top) return;
    const kind = kindOfWeakness(top.key);
    if (kind) return go(aptitudeDrillHref([kind]).replace(/^#\//, ''));
    startPractice([weaknessQuestion(top, j.sessions)], '약점 질문 3분 면접', 'weakness');
  };
  // 같은 질문에 다시 답하는 게 먼저. 고친 만큼이 첫 시도와 나란히 보인다
  const actions: { label: string; run: () => void }[] = [
    ...(retry ? [{ label: retry.voice ? `${retry.n}번 질문 소리 내어 다시 답하기` : `${retry.n}번 질문 다시 답하기`, run: retry.open }] : []),
    ...(goalId ? [{ label: `${session.target.company} 준비 이어서 하기`, run: () => go(`goal/${goalId}`) }] : top ? [{ label: '이 약점 질문으로 한 번 더', run: again }] : []),
    { label: '오늘 할 일 보기', run: () => go('today') },
    ...(!goalId ? [{ label: '약점 지도 보기', run: () => go('me/weakness') }] : []),
  ];
  const [first, ...more] = actions;
  return (
    <div className="next-step card">
      <h2>이제 뭘 하면 좋을까요?</h2>
      <ExperienceLoop session={session} onUpdate={onUpdate} onRetry={retry?.open} />
      {items.length > 0 ? (
        <>
          <p className="muted">{goalId ? '이번 면접에서 보인 약점이에요. 과제로 담아 두면 다음 연습에서 고쳤는지 확인해 드려요.' : '이번 연습에서 보인 약점이에요. 과제로 담아 두면 다음 면접에서 고쳤는지 확인해 드려요.'}</p>
          <ul className="next-weak">
            {items.map((w, i) => (
              <li key={w.key}>
                <span>
                  <strong>{w.label}</strong>
                  <span className="muted small">{i === 0 && nextOne?.key === w.key ? `다음 면접에서 지킬 것: ${nextOneTip(w)}` : practiceQuestFor(w).title}</span>
                </span>
                {has(w.key) ? (
                  <span className="done-chip">담았어요</span>
                ) : (
                  <button className="btn btn--sm" onClick={() => add(w.key)}>
                    과제로 담기
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">이번엔 눈에 띄는 약점이 없었어요. 같은 질문을 다시 답해 보거나 다음 단계로 넘어가 보세요.</p>
      )}
      {/* 끝에서 할 일은 하나만 크게. 나머지는 글자 링크로 한 줄에 */}
      <div className="next-actions">
        <button className="btn btn--primary btn--lg" onClick={first.run}>
          {first.label}
        </button>
        {more.length > 0 && (
          <p className="next-links">
            {more.map((m) => (
              <button key={m.label} className="link-btn" onClick={m.run}>
                {m.label}
              </button>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}

/** 글 답변은 글에서 센 군말과 흐린 말끝만 칠한다 */
