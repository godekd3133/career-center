import { useState } from 'react';
import { CalendarClock, ChevronRight } from 'lucide-react';
import { digestProfile, goalMismatches, withCoverLetter, firstMockTarget, firstScreenFor, topWeaknesses, type Goal } from '@cc/core';
import { api } from '../lib/api.ts';
import { recentAskedQuestions } from '../lib/recentQuestions.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { useBusy } from '../lib/useBusy.ts';
import { prepRunningElsewhere, targetOf, usePrep } from '../lib/goalPrep.ts';
import { AnswerModePick } from './AnswerModePick.tsx';
import { InlineWaiting } from './Waiting.tsx';
import '../firstInterview.css';

/**
 * 서류 합격 직후 첫 화면: 공고로 목표를 막 만들었거나 면접 날짜가 생겼는데 아직 이 회사로 연습하지 않았으면
 * 목표 화면 맨 위에 "면접까지 며칠"과 그 회사 기출(출처가 있는 것만)을 먼저 보여 주고, 버튼 하나로 첫 질문까지 간다.
 * 메일을 받은 순간에는 말할 준비가 안 돼 있어서 글로 답하기가 기본이다 (이번 면접에만, 설정은 바꾸지 않는다)
 */
export function FirstInterviewCard({ goal }: { goal: Goal }) {
  const j = useJourney();
  const [settings] = useSettings();
  const prep = usePrep(goal.id);
  const [typed, setTyped] = useState(true);
  const { busy, error, run, cancel } = useBusy();
  const first = firstScreenFor(goal, j.sessions);
  if (!first) return null;
  const kind = first.tech ? '기술 면접' : '모의면접';
  const noAi = settings.provider === 'demo' && !goal.research;

  const start = () =>
    run(async (signal) => {
      if (!goal.research) return;
      const target = targetOf(goal, firstMockTarget(first));
      const weak = topWeaknesses(j.weakness, 3).map((w) => w.label);
      const { questions } = await api.questions(settings.provider, target, goal.research, withCoverLetter(digestProfile(j.profile), goal), weak, signal, [], recentAskedQuestions(goal.id), goalMismatches(goal, { cards: j.cards, resumeText: j.profile.resumeText }));
      if (signal.aborted) return;
      const id = uid();
      saveSession({ id, createdAt: new Date().toISOString(), provider: settings.provider, target, insight: goal.research, questions, answers: [], status: 'in-progress', goalId: goal.id, kind: 'goal', startTyped: typed });
      go(`interview/${id}`);
    });

  return (
    <section className="first-iv" aria-label="첫 연습">
      <div className="first-iv-head">
        <CalendarClock size={22} aria-hidden />
        <strong className="first-iv-dday">{/* 면접까지 며칠은 목표 머리(GoalHeader)에 크게 있다 */}
          {first.daysLeft === null ? `${goal.company} 첫 연습` : '면접 전에 첫 질문부터 받아 봐요'}</strong>
      </div>
      {first.past.length > 0 && (
        <div className="first-iv-past">
          <span className="small first-iv-label">{goal.company}에서 나왔던 질문</span>
          <ul>
            {first.past.map((q) => (
              <li key={q.question}>
                {q.question}
                {q.note && <span className="muted small">{q.note}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* AI가 없으면 회사 알아보기가 시작되지 않아 버튼이 계속 막힌다. 막힌 버튼 대신 AI 연결로 보낸다 */}
      {noAi ? (
        <>
          <p className="small first-iv-note">{goal.company} 질문을 고르려면 AI가 필요해요. 연결하면 바로 첫 질문을 받을 수 있어요.</p>
          <a className="btn btn--primary btn--lg first-iv-go" href="#/me/plan">
            AI 연결하기 <ChevronRight size={18} aria-hidden />
          </a>
        </>
      ) : (
        <>
          {!busy && <AnswerModePick compact typed={typed} onChange={setTyped} />}
          {busy ? (
            <InlineWaiting text={`${goal.company} 면접관이 첫 질문을 고르고 있어요.`} onCancel={() => cancel('기다리지 않고 멈췄어요.')} />
          ) : (
            <button className="btn btn--primary btn--lg first-iv-go" disabled={!goal.research} onClick={() => void start()}>
              {goal.research ? `${kind} 첫 질문 받기` : prep.step === 'research' ? '회사 알아보는 중이에요' : '회사부터 알아볼게요'}
              {goal.research && <ChevronRight size={18} aria-hidden />}
            </button>
          )}
          {error && !busy && <div className="alert">{error}</div>}
          {!goal.research && prep.error && <p className="small first-iv-note">회사 알아보기가 멈췄어요. 아래 1단계에서 다시 알아보면 바로 시작할 수 있어요.</p>}
          {!goal.research && !prep.step && !prep.error && prepRunningElsewhere(goal) && <p className="small first-iv-note">다른 기기에서 회사를 알아보고 있어요. 끝나면 여기에도 바로 보여요.</p>}
        </>
      )}
      <p className="muted small first-iv-note">질문 3개로 짧게 해요. 회사 알아보기와 자소서 고칠 곳은 내일 봐도 돼요.</p>
    </section>
  );
}
