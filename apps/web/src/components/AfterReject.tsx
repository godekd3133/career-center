import { useMemo, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { addQueued, carryTargets, questionsToCarry, rejectLeftovers, speakingGainLine, type Debrief, type Goal, type InterviewQuestion } from '@cc/core';
import { updateGoals, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { toast } from '../lib/celebrate.ts';
import { Coach } from './Character.tsx';
import { CountUp } from './CountUp.tsx';
import { startGoalPractice } from './PracticedMatch.tsx';
import '../afterInterview.css';

/**
 * 떨어졌다고 적은 뒤: 끝나는 화면이 아니라 다음으로 잇는 화면.
 * 이번 지원에서 남은 것을 기록에서 센 숫자로 보여 주고, 막힌 질문 다시 답하기, 다른 목표로 질문 가져가기, 비슷한 공고 보기로 잇는다.
 * 위로는 한 줄만, 탓하는 말 없이.
 */
export function AfterReject({ goal, debrief }: { goal: Goal; debrief: Debrief }) {
  const j = useJourney();
  const [settings] = useSettings();
  const left = useMemo(() => rejectLeftovers(goal, j.sessions, j.quests), [goal, j.sessions, j.quests]);
  const targets = carryTargets(j.goals, goal.id);
  const carry = questionsToCarry(goal);
  const [picking, setPicking] = useState(false);
  // 이미 이 목표의 질문을 가져간 목표
  const carriedTo = new Set(targets.filter((t) => carry.length && carry.every((c) => (t.queuedQuestions ?? []).some((q) => q.text === c.text))).map((t) => t.id));

  const retry = () => {
    if (!left.retryOne) return;
    const q: InterviewQuestion = {
      id: 'stuck1',
      text: left.retryOne,
      category: 'past',
      intent: `${debrief.round}에서 막혔던 질문 다시 답해 보기`,
      traitsProbed: [],
      timeLimitSec: 90,
      fromPastQuestion: true,
      basis: '지난 면접에서 실제로 받은 질문이에요',
      askedBy: null,
    };
    startGoalPractice(goal, [q], settings.provider);
  };

  const carryTo = (target: Goal) => {
    updateGoals((list) => list.map((g) => (g.id === target.id ? { ...g, queuedQuestions: addQueued(g.queuedQuestions, carry) } : g)));
    toast(`${target.company} 연습에 질문 ${carry.length}개를 넣었어요`, '3분 면접과 모의면접에서 물어볼게요');
    setPicking(false);
  };

  const stats = [
    { n: left.received, label: '받은 질문' },
    { n: left.practiced, label: '미리 연습한 질문' },
    { n: left.stuck, label: '막혔던 답' },
    { n: left.questsDone, label: '끝낸 과제' },
  ].filter((s, k) => k === 0 || s.n > 0);

  return (
    <div className="ar">
      <div className="ar-hero">
        <Coach pose="note" size={64} />
        <p>
          수고 많았어요. {goal.company}{' '}
          {left.received ? '준비에서 남은 걸 모아 봤어요. 다음 지원에 그대로 가져가요.' : '준비하며 쌓은 기록은 그대로 남아 있어요.'}
        </p>
      </div>
      {left.received > 0 && (
        <div className="ar-stats">
          {stats.map((s) => (
            <div key={s.label} className="ar-stat">
              <strong>
                <CountUp value={s.n} />
              </strong>
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      )}
      {left.speaking && (
        <p className="ar-gain small">
          <Check size={15} strokeWidth={3} /> {speakingGainLine(left.speaking)} 좋아졌어요
        </p>
      )}
      <div className="ar-next">
        {left.retryOne && goal.research && (
          <div className="ar-step">
            <span className="small muted">막혔던 질문</span>
            <strong className="ar-q">{left.retryOne}</strong>
            <button className="btn btn--primary btn--sm" onClick={retry}>
              다시 답하기
            </button>
          </div>
        )}
        {carry.length > 0 && targets.length > 0 && (
          <div className="ar-step">
            <span className="small muted">받은 질문 {carry.length}개를 다른 면접 준비에 넣어요</span>
            {!picking ? (
              <button className="btn btn--sm" onClick={() => setPicking(true)}>
                다른 목표로 가져가기
              </button>
            ) : (
              <div className="chips">
                {targets.map((t) => (
                  <button key={t.id} className={`chip ${carriedTo.has(t.id) ? 'selected' : ''}`} disabled={carriedTo.has(t.id)} onClick={() => carryTo(t)}>
                    {carriedTo.has(t.id) ? '넣었어요 ' : ''}
                    {t.company} {t.role}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <a className="ar-link" href="#/jobs">
          {goal.role} 공고 더 보기 <ArrowRight size={16} />
        </a>
      </div>
    </div>
  );
}
