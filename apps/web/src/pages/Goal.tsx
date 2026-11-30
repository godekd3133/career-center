import { Check, Compass, Mic } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FIT_TOTAL_MINUTES, fitMinutesLeft, applyQuestToGaps, joinWithJosa, practiceDoneBy, daysUntil, deadlineGuide, deadlineTimeOf, earlyDeadline, firstScreenFor, koreanTime, vagueConditions, type Goal } from '@cc/core';
import { DueTime } from '../components/Jobs.tsx';
import { clearReturnGoal, readReturnGoal, setGoalArchived } from '../lib/store.ts';
import { useJourney, currentStage, stageProgress, STAGES, type StageKey } from '../lib/journey.ts';
import { InterviewDay } from '../components/InterviewDay.tsx';
import { DemoNote } from '../components/DemoNote.tsx';
import { autoPrep, targetOf } from '../lib/goalPrep.ts';
import { GoalSchedule, NotifyNudge } from '../components/GoalSchedule.tsx';
import { PracticeArea } from '../components/PracticeArea.tsx';
import { FirstInterviewCard } from '../components/FirstInterview.tsx';
import { GoalHeader } from '../components/GoalHeader.tsx';
import { RecallChip } from '../components/RecallChip.tsx';
import { FormRewritePage } from './goal/FormRewrite.tsx';
import { LetterAskStart, SubmittedLetterPage } from './goal/SubmittedLetter.tsx';
import { TailorPage } from './goal/Tailor.tsx';
import { CompanyFitPage } from './goal/CompanyFit.tsx';
import './goal/companyFit.css';
import { PostingPage } from './goal/PostingPage.tsx';
import { ResearchStage } from './goal/ResearchStage.tsx';
import { CompareStage } from './goal/CompareStage.tsx';
import { PrepareStage } from './goal/PrepareStage.tsx';
import { KnownQuestions } from './goal/KnownQuestions.tsx';
import { RehearsalPage } from './goal/Rehearsal.tsx';
import { DocReviewPage } from './retro/DocReview.tsx';
import { DocWaitCard } from '../components/DocWait.tsx';
import { GoalResumeCard } from '../components/resume/ResumeVersions.tsx';
import { rememberAppliedResume } from '../lib/resumeVersions.ts';
import { goalPhase, phaseEnded } from '../lib/goalPhase.ts';

export function GoalPage({ goalId, stage, tab }: { goalId: string; stage?: string; tab?: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  // 주소로 단계를 바로 열 수 있다 (#/goal/<id>/practice, 연습 탭까지는 #/goal/<id>/practice/doc)
  const [open, setOpen] = useState<StageKey | null>(() => STAGES.find((s) => s.key === stage)?.key ?? null);
  useEffect(() => {
    if (open) requestAnimationFrame(() => document.querySelector('.stage.open')?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, []);
  const quests = j.quests.filter((q) => q.goalId === goalId);
  // 목표를 처음 열면 회사 알아보기와 나와 비교하기를 알아서 시작한다 (버튼을 누르지 않아도)
  useEffect(() => {
    if (goal) autoPrep(goal);
    // 경험 찾기에서 이 목표로 돌아왔으면 돌아가기 버튼을 거둔다
    if (readReturnGoal()?.goalId === goalId) clearReturnGoal();
  }, [goalId]);
  const sessions = j.sessions.filter((s) => s.goalId === goalId);
  // 연습 과제는 담은 뒤 이 회사 모의면접에서 세 문항 이상 답하고, 겨냥한 약점이 다시 나오지 않으면 끝난다
  useEffect(() => {
    const pending = quests.filter((q) => q.category === 'practice' && q.status === 'accepted');
    if (!pending.length) return;
    const done = pending.map((q) => ({ q, s: sessions.find((x) => practiceDoneBy(q, x)) })).filter((x) => x.s);
    if (!done.length) return;
    const at = new Date().toISOString();
    const finished = done.map(({ q, s }) => ({ ...q, status: 'done' as const, doneAt: at, submission: { kind: 'practice' as const, sessionId: s!.id } }));
    j.setQuests((list) => list.map((q) => finished.find((f) => f.id === q.id) ?? q));
    // 연습으로 채운 빈 곳도 공고 비교에 반영한다
    if (goal?.roadmap) {
      const roadmap = finished.reduce((r, q) => applyQuestToGaps(r, q), goal.roadmap);
      j.setGoals((list) => list.map((g) => (g.id === goalId ? { ...g, roadmap } : g)));
    }
  }, [quests.length, sessions.length]);
  if (!goal)
    return (
      <div className="page">
        <p>목표를 찾을 수 없어요.</p>
        <a href="#/goals">목표 목록으로</a>
      </div>
    );

  const counts = {
    questsDone: quests.filter((q) => q.status === 'done').length,
    questsActive: quests.filter((q) => q.status === 'accepted').length,
    sessionsDone: sessions.filter((s) => s.answers.length).length,
  };
  const now = currentStage(goal, counts);
  const progress = stageProgress(goal, counts);
  const shown = open ?? now;
  // 머리의 단계 칸을 누르면 그 단계를 열고 그리로 내려간다
  const pickStage = (key: StageKey) => {
    setOpen(key);
    requestAnimationFrame(() => document.querySelector(`.stage[data-stage="${key}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };
  const updateGoal = (patch: Partial<Goal>) => j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)));
  // 양식에 맞춰 쓰기는 목표 안의 따로 된 화면이다 (#/goal/<id>/form)
  if (stage === 'form') return <FormRewritePage goal={goal} update={updateGoal} />;
  // 자소서 질문 하나 바로 답하기 (#/goal/<id>/ask/<번호>, 오늘 할 일에서 온다)
  if (stage === 'ask') return <LetterAskStart goal={goal} index={Number(tab)} />;
  // 내가 낸 자소서 붙여 넣기 (#/goal/<id>/letter)
  if (stage === 'letter') return <SubmittedLetterPage goal={goal} update={updateGoal} />;
  // 공고에 맞춰 고치기도 따로 된 화면이다 (#/goal/<id>/tailor)
  if (stage === 'tailor') return <TailorPage goal={goal} update={updateGoal} />;
  // 이 회사에 맞추기도 따로 된 화면이다 (#/goal/<id>/fit)
  if (stage === 'fit') return <CompanyFitPage goal={goal} update={updateGoal} />;
  // 공고 원문도 목표 안의 따로 된 화면에서 본다 (#/goal/<id>/posting)
  // 면접 전날 30분 연습도 따로 된 화면이다 (#/goal/<id>/rehearsal)
  if (stage === 'rehearsal') return <RehearsalPage goal={goal} />;
  // 떨어진 서류 돌아보기 (#/goal/<id>/doc-review)
  if (stage === 'doc-review') return <DocReviewPage goal={goal} update={updateGoal} />;
  if (stage === 'posting') return <PostingPage goal={goal} onPosting={(postingText) => updateGoal({ postingText })} />;
  const dday = goal.interviewDate ? daysUntil(goal.interviewDate) : null;
  /*
   * 상태별로 보이는 버튼 (주 버튼은 화면에 하나. 제품-원칙 화면 규칙 1)
   * | 상태        | 이 회사 면접 연습 30분          | 이 서류로 면접 연습하기 | 지원했어요(마감 카드)           | 알림 켜기 |
   * |-------------|--------------------------------|------------------------|--------------------------------|-----------|
   * | 진행 중     | 보조, 면접 전날과 당일에는 주  | 면접 이틀 이상 전이면 주 | 주 (첫 질문 카드가 있으면 보조) | 보조      |
   * | 결과 기다림 | 보조                           | 보조                   | 없음 (이미 냄)                  | 보조      |
   * | 붙음(최종)  | 숨김                           | 숨김                   | 없음                            | 숨김      |
   * | 떨어짐      | 숨김 (복기 안 "다시 답하기"가 주) | 숨김                 | 없음                            | 숨김      |
   * | 보관        | 숨김 ("다시 꺼내기"만 보조)     | 숨김                   | 없음                            | 숨김      |
   * 준비하기나 면접 연습 단계가 열려 있으면 그 안의 버튼이 주라서, 위쪽 두 연습 버튼은 보조로 둔다.
 * 서류 카드 안: 만들기, 고치기, 보기, 쓰기는 보조. 다시 열기, 찌를 곳 보기는 글자 버튼.
   */
  const phase = goalPhase(goal);
  const ended = phaseEnded(phase);
  const eveOrDay = dday !== null && dday >= 0 && dday <= 1;
  // 막 만든 목표의 "첫 질문 받기"가 보이면 그게 이 화면의 주 버튼이다
  const firstShown = !!firstScreenFor(goal, j.sessions);
  // 준비하기와 면접 연습 단계는 안에 저마다 주 버튼이 있다. 그 단계가 열려 있으면 위쪽 버튼은 보조로 둔다
  const stageHasMain = shown === 'prepare' || shown === 'practice';
  const rehearsalMain = phase === 'active' && eveOrDay && !stageHasMain;
  // 면접이 이틀 이상 남았으면 "이 서류로 면접 연습하기"가 이 화면의 주 버튼이다
  const docMain = phase === 'active' && dday !== null && dday >= 2 && !firstShown && !stageHasMain;
  const deadline = deadlineGuide(goal);
  // 공고 원문에 밤 12시가 아닌 마감 시각이 있으면 함께 보여 준다 ("10월 24일 오후 6시 마감")
  const dueTime = goal.posting?.deadline ? deadlineTimeOf({ deadline: goal.posting.deadline, postingText: goal.postingText }) : null;

  const summary: Record<StageKey, string> = {
    research: goal.research?.talentTraits.length ? `${joinWithJosa(goal.research.talentTraits.slice(0, 3).map((t) => t.trait), '을', '를')} 중요하게 봐요` : '',
    compare: goal.roadmap ? `채운 곳 ${goal.roadmap.gaps.filter((g) => g.coverage === 'covered').length}개, 채울 곳 ${goal.roadmap.gaps.filter((g) => g.coverage !== 'covered').length}개` : '',
    prepare: !quests.length ? '' : counts.questsActive ? `과제 ${counts.questsActive}개가 남았어요` : counts.questsDone ? '과제를 다 끝냈어요' : '',
    practice: counts.sessionsDone ? `모의면접 ${counts.sessionsDone}번 했어요` : '',
    // 며칠 남았는지는 머리에 크게 있으니 여기서는 날짜만
    interview: dday !== null ? (dday > 0 ? `${Number(goal.interviewDate.slice(5, 7))}월 ${Number(goal.interviewDate.slice(8, 10))}일 면접` : dday === 0 ? '오늘 면접이에요' : '면접을 봤어요') : '',
  };

  return (
    <div className="page narrow">
      {/* 화면 제목(회사 이름), 5단계 중 어디인지, 면접이나 마감까지 며칠 */}
      <GoalHeader goal={goal} now={now} progress={progress} onPick={pickStage} />
      <RecallChip screen="goal" className="recall--goal" ctx={{ screen: 'goal', goalId: goal.id }} />
      {/* 막 만든 목표나 서류 합격(면접 날짜가 생김) 직후에는 면접까지 며칠과 기출, 첫 질문 버튼을 맨 위에 */}
      <FirstInterviewCard goal={goal} />
      {!ended && (
        <a className={`btn ${rehearsalMain ? 'btn--primary btn--lg' : ''} rehearsal-btn`} href={`#/goal/${goal.id}/rehearsal`}>
          <Mic size={18} /> 이 회사 면접 연습
          <span className="small">30분</span>
        </a>
      )}
      {goal.archivedAt && (
        <div className="archived-note">
          <span className="small">보관한 목표예요. 오늘 할 일에 나오지 않아요.</span>
          <button className="btn btn--sm" onClick={() => setGoalArchived(goal.id, false)}>
            다시 꺼내기
          </button>
        </div>
      )}
      {goal.posting && (
        <p className="small muted goal-posting">
          {goal.posting.source} 공고{goal.posting.deadline ? `, ${goal.posting.deadline.slice(0, 10)}${earlyDeadline(dueTime) ? ` ${koreanTime(dueTime)}` : ''} 마감` : ''}.{' '}
          <a href={`#/goal/${goal.id}/posting`}>원문 보기</a>
          {goal.application?.status === 'applied' && <span className="applied-tag">지원했어요</span>}
        </p>
      )}
      {vagueConditions(goal.postingText).length > 0 && (
        <p className="small muted goal-posting">
          공고에 근무 조건이 협의로 적혀 있어요. <a href={`#/goal/${goal.id}/posting`}>전화 말고 글로 묻기</a>
        </p>
      )}
      {deadline && (
        <div className={`deadline-card ${deadline.daysLeft <= 2 ? 'urgent' : ''}`}>
          <div>
            {/* 며칠 남았는지는 머리에 크게 있어서 여기서는 할 일만 */}
            <strong>{deadline.daysLeft < 0 ? '지원했나요?' : '서류를 냈다면 알려 주세요'}</strong>
            {deadline.daysLeft >= 0 && goal.posting && <DueTime job={{ deadline: goal.posting.deadline, postingText: goal.postingText }} />}
            <p className="small muted">{deadline.daysLeft < 0 ? '표시해 두면 면접 준비로 넘어가요.' : deadline.detail}</p>
          </div>
          <div className="row">
            {deadline.daysLeft >= 0 && (
              <a className="btn btn--sm" href={`#/goal/${goal.id}/form`}>
                {goal.formRewrite?.items.length ? '자소서 보기' : '자소서 쓰기'}
              </a>
            )}
            <button
              className={`btn btn--sm ${firstShown ? '' : 'btn--primary'}`}
              onClick={() => {
                updateGoal({ application: { status: 'applied', at: new Date().toISOString() } });
                rememberAppliedResume(goal);
              }}
            >
              지원했어요
            </button>
            {deadline.daysLeft < 0 && (
              <button className="btn btn--ghost btn--sm" onClick={() => updateGoal({ application: { status: 'skipped', at: new Date().toISOString() } })}>
                못 했어요
              </button>
            )}
          </div>
        </div>
      )}
      {/* 지원서를 쓰는 동안: 회사 세 줄, 내 이야기 하나, 첫 문단까지 20분 */}
      {!goal.archivedAt && !goal.interviewDate && goal.application?.status !== 'applied' && (
        <a className="card card--link cf-entry" href={`#/goal/${goal.id}/fit`}>
          <Compass size={20} aria-hidden />
          <span className="grow">
            <strong>이 회사에 맞추기</strong>
            <span className="muted small">
              {' '}
              {goal.fit?.done.includes('write') ? '맞춰 둔 첫 문단 보기' : '회사가 원하는 것과 내 이야기 하나, 첫 문단까지'}
            </span>
          </span>
          <span className="cf-entry-time small">{goal.fit ? (fitMinutesLeft(goal.fit.done) ? `${fitMinutesLeft(goal.fit.done)}분 남음` : '다 했어요') : `약 ${FIT_TOTAL_MINUTES}분`}</span>
        </a>
      )}
      <DocWaitCard goal={goal} />
      <GoalResumeCard goal={goal} practice={!ended} main={docMain} />
      <DemoNote what="이 회사 인재상과 공고에 맞춘 과제와 질문을 받아요" />

      {!ended && <NotifyNudge goal={goal} />}
      <ol className="journey">
        {STAGES.map((s, i) => {
          // 끝난 단계만 초록 체크, 결과는 있지만 할 일이 남은 단계는 하는 중으로 따로 보여 준다
          const state = s.key === now ? 'now' : progress[s.key] === 'done' ? 'done' : progress[s.key] === 'doing' ? 'doing' : 'next';
          const isOpen = shown === s.key;
          return (
            <li key={s.key} data-stage={s.key} className={`stage stage--${state} ${isOpen ? 'open' : ''}`}>
              <button className="stage-head" onClick={() => setOpen(isOpen ? null : s.key)} aria-expanded={isOpen}>
                <span className="stage-dot">{state === 'done' ? <Check size={26} strokeWidth={3.5} /> : i + 1}</span>
                <span className="stage-title">
                  <strong>{s.title}</strong>
                  <span className="muted small">
                    {state === 'doing' && <span className="stage-doing">하는 중</span>}
                    {summary[s.key] || s.hint}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="stage-body">
                  {s.key === 'research' && (
                    <ResearchStage goal={goal} onPosting={(postingText) => updateGoal({ postingText })} onNext={() => setOpen('compare')} />
                  )}
                  {s.key === 'compare' && <CompareStage goal={goal} cards={j.cards} />}
                  {s.key === 'prepare' && <PrepareStage goal={goal} quests={quests} />}
                  {s.key === 'practice' && <KnownQuestions goal={goal} onSave={(extraNotes) => updateGoal({ extraNotes })} />}
                  {s.key === 'practice' && <PracticeArea goal={goal} update={updateGoal} makeTarget={(extra) => targetOf(goal, extra)} start={tab} />}
                  {s.key === 'interview' && (
                    <>
                      <InterviewDay goal={goal} update={updateGoal} start={stage === 'interview' ? tab : undefined} />
                      <GoalSchedule goal={goal} update={updateGoal} />
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
