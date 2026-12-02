import { useState } from 'react';
import { aptitudeDrillHref, kindOfWeakness, nextOneTip, practiceQuestFor, sessionWeaknesses, weaknessQuestion, type InterviewSession, type NextOne } from '@cc/core';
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
  const has = (key: string) => added.includes(key) || j.quests.some((q) => q.goalId === goalId && q.weaknessKey === key && q.status !== 'dropped');
  const add = (key: string) => {
    if (!goalId) return;
    const p = practiceQuestFor(j.weakness[key]);
    j.setQuests((list) => [...list, { id: uid(), goalId, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
    setAdded((x) => [...x, key]);
    toast('준비 과제로 담았어요', `${session.target.company} 목표에서 이어서 할 수 있어요`);
  };
  const top = items[0];
  const again = () => {
    if (!top) return;
    const kind = kindOfWeakness(top.key);
    if (kind) return go(aptitudeDrillHref([kind]).replace(/^#\//, ''));
    startPractice([weaknessQuestion(top, j.sessions)], '약점 질문 3분 면접', 'weakness');
  };
  return (
    <div className="next-step card">
      <h2>이제 뭘 하면 좋을까요?</h2>
      <ExperienceLoop session={session} onUpdate={onUpdate} onRetry={retry?.open} />
      {items.length > 0 ? (
        <>
          <p className="muted">{goalId ? '이번 면접에서 보인 약점이에요. 과제로 담아 두면 다음 연습에서 고쳤는지 확인해 드려요.' : '이번 연습에서 보인 약점이에요. 같은 약점을 겨냥한 질문으로 한 번 더 하면 고쳤는지 바로 보여요.'}</p>
          <ul className="next-weak">
            {items.map((w, i) => (
              <li key={w.key}>
                <span>
                  <strong>{w.label}</strong>
                  <span className="muted small">{i === 0 && nextOne?.key === w.key ? `다음 면접에서 지킬 것: ${nextOneTip(w)}` : practiceQuestFor(w).title}</span>
                </span>
                {goalId ? (
                  has(w.key) ? (
                    <span className="done-chip">담았어요</span>
                  ) : (
                    <button className="btn btn--sm" onClick={() => add(w.key)}>
                      과제로 담기
                    </button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="muted">이번엔 눈에 띄는 약점이 없었어요. 같은 질문을 다시 답해 보거나 다음 단계로 넘어가 보세요.</p>
      )}
      <div className="row">
        {/* 같은 질문에 다시 답하는 게 먼저. 고친 만큼이 첫 시도와 나란히 보인다 */}
        {retry && (
          <button className="btn btn--primary" onClick={retry.open}>
            {retry.voice ? `${retry.n}번 질문 소리 내어 다시 답하기` : `${retry.n}번 질문 다시 답하기`}
          </button>
        )}
        {goalId ? (
          <button className={`btn ${retry ? 'btn--ghost' : 'btn--primary'}`} onClick={() => go(`goal/${goalId}`)}>
            {session.target.company} 준비 이어서 하기
          </button>
        ) : top ? (
          <button className={`btn ${retry ? 'btn--ghost' : 'btn--primary'}`} onClick={again}>
            이 약점 질문으로 한 번 더
          </button>
        ) : null}
        <button className={`btn ${goalId || top || retry ? 'btn--ghost' : 'btn--primary'}`} onClick={() => go('today')}>
          오늘 할 일 보기
        </button>
        {!goalId && (
          <button className="btn btn--ghost" onClick={() => go('me/weakness')}>
            약점 지도 보기
          </button>
        )}
      </div>
    </div>
  );
}

/** 글 답변은 글에서 센 군말과 흐린 말끝만 칠한다 */
