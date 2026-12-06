import { ArrowLeft, ArrowRight, Compass, Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fitProgress, applyQuestToGaps, joinWithJosa, practiceDoneBy, daysUntil, deadlineGuide, deadlineTimeOf, earlyDeadline, firstScreenFor, koreanTime, vagueConditions, type Goal } from '@cc/core';
import { DueTime } from '../components/Jobs.tsx';
import { clearReturnGoal, readReturnGoal, setGoalArchived } from '../lib/store.ts';
import { useJourney, currentStage, stageProgress, STAGES, type StageKey } from '../lib/journey.ts';
import { InterviewDay, defaultInterviewPart, type InterviewPart } from '../components/InterviewDay.tsx';
import { DemoNote } from '../components/DemoNote.tsx';
import { autoPrep, targetOf } from '../lib/goalPrep.ts';
import { GoalSchedule, NotifyNudge } from '../components/GoalSchedule.tsx';
import { PracticeArea } from '../components/PracticeArea.tsx';
import { FirstInterviewCard } from '../components/FirstInterview.tsx';
import { GoalHeader } from '../components/GoalHeader.tsx';
import { RecallChip } from '../components/RecallChip.tsx';
import { GoalGrowthLine, GoalHireIntro } from '../components/GrowthCard.tsx';
import { FormRewritePage } from './goal/FormRewrite.tsx';
import { LetterAskStart, SubmittedLetterPage } from './goal/SubmittedLetter.tsx';
import { TailorPage } from './goal/Tailor.tsx';
import { CompanyFitPage } from './goal/CompanyFit.tsx';
import { GoalPortfolioPage } from './Portfolio.tsx';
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
import { Character, DEFAULT_AVATAR } from '../components/Character.tsx';
import '../goalPage.css';

/** 목표 화면은 두 묶음으로 나눠 본다: 단계별 준비(한 번에 한 단계씩), 서류와 공고 */
type GoalView = 'stages' | 'docs';

export function GoalPage({ goalId, stage, tab }: { goalId: string; stage?: string; tab?: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  // 주소로 단계를 바로 열 수 있다 (#/goal/<id>/practice, 연습 탭까지는 #/goal/<id>/practice/doc, 서류와 공고는 #/goal/<id>/docs)
  const [open, setOpen] = useState<StageKey | null>(() => STAGES.find((s) => s.key === stage)?.key ?? null);
  const [view, setView] = useState<GoalView>(stage === 'docs' ? 'docs' : 'stages');
  // 단계 페이지가 어느 쪽에서 들어오는지 (앞 단계로 가면 왼쪽에서, 뒤 단계로 가면 오른쪽에서)
  const [dir, setDir] = useState<'fwd' | 'back' | 'none'>('none');
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open || stage === 'docs') requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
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
  const shownIdx = STAGES.findIndex((s) => s.key === shown);
  // 주소도 지금 보는 묶음으로 바꿔 둔다 (새로 고침해도 그 자리). 화면을 다시 그리지 않게 기록만 바꾼다
  const remember = (part: string) => history.replaceState(history.state, '', `#/goal/${goalId}/${part}`);
  // 탭 줄이 화면 위로 지나갔거나 한참 아래 있으면 그리로 올려 준다
  const bringIntoView = () =>
    requestAnimationFrame(() => {
      const top = tabsRef.current?.getBoundingClientRect().top;
      if (top !== undefined && (top < 60 || top > window.innerHeight * 0.35)) tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  // 머리의 단계 칸이나 이전, 다음 버튼을 누르면 그 단계 페이지를 연다
  const pickStage = (key: StageKey) => {
    const to = STAGES.findIndex((s) => s.key === key);
    setDir(view !== 'stages' || to === shownIdx ? 'none' : to > shownIdx ? 'fwd' : 'back');
    setOpen(key);
    setView('stages');
    remember(key);
    bringIntoView();
  };
  const pickView = (v: GoalView) => {
    if (v === view) return;
    setDir('none');
    setView(v);
    remember(v === 'docs' ? 'docs' : shown);
  };
  const updateGoal = (patch: Partial<Goal>) => j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)));
  // 양식에 맞춰 쓰기는 목표 안의 따로 된 화면이다 (#/goal/<id>/form)
  if (stage === 'form') return <FormRewritePage goal={goal} update={updateGoal} />;
  // 자소서 질문 하나 바로 답하기 (#/goal/<id>/ask/<번호>, 오늘 할 일에서 온다)
  if (stage === 'ask') return <LetterAskStart goal={goal} index={Number(tab)} />;
  // 내가 낸 자소서 붙여 넣기 (#/goal/<id>/letter)
  if (stage === 'letter') return <SubmittedLetterPage goal={goal} update={updateGoal} />;
  // 공고에 맞춰 고치기도 따로 된 화면이다 (#/goal/<id>/tailor, 표준 이력서 줄은 #/goal/<id>/tailor/resume)
  if (stage === 'tailor') return <TailorPage key={tab ?? ''} goal={goal} update={updateGoal} resume={tab === 'resume'} />;
  // 이 회사에 맞추기도 따로 된 화면이다 (#/goal/<id>/fit)
  if (stage === 'fit') return <CompanyFitPage goal={goal} update={updateGoal} />;
  // 공고 맞춤 포트폴리오 (#/goal/<id>/portfolio)
  if (stage === 'portfolio') return <GoalPortfolioPage goal={goal} update={updateGoal} />;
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
  const stageHasMain = view === 'stages' && (shown === 'prepare' || shown === 'practice');
  const rehearsalMain = phase === 'active' && eveOrDay && !stageHasMain;
  // 면접이 이틀 이상 남았으면 "이 서류로 면접 연습하기"가 이 화면의 주 버튼이다
  const docMain = phase === 'active' && dday !== null && dday >= 2 && !firstShown && !stageHasMain;
  const deadline = deadlineGuide(goal);
  const fitTrack = fitProgress(goal.id, j.quests);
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

  // 지금 할 일 한 줄: 햄스터가 크게 말해 준다
  const nowIdx = STAGES.findIndex((s) => s.key === now);
  const allDone = now === 'interview' && progress.interview === 'done';
  const say: { title: string; sub: string } = ended
    ? { title: '이 목표는 여기까지 왔어요', sub: '지나온 단계마다 기록이 남아 있어요. 받은 질문은 다음 면접 연습에 이어져요.' }
    : rehearsalMain
      ? { title: dday === 0 ? '오늘 면접이에요' : '내일 면접이에요', sub: '이 회사 질문으로 30분만 소리 내어 연습하고 가요.' }
      : allDone
        ? { title: '다섯 단계를 모두 지나왔어요', sub: summary.interview || STAGES[4].hint }
        : { title: `지금은 ${STAGES[nowIdx].title} 차례예요`, sub: summary[now] || STAGES[nowIdx].hint };
  const stageState = (key: StageKey) => (key === now && !allDone ? 'now' : progress[key] === 'done' ? 'done' : progress[key] === 'doing' ? 'doing' : 'next');
  const STATE_LABEL = { now: '지금 단계', done: '끝낸 단계', doing: '하는 중', next: '다음에 할 단계' } as const;
  const prev = STAGES[shownIdx - 1];
  const next = STAGES[shownIdx + 1];
  const showing = STAGES[shownIdx];

  return (
    <div className="page narrow goal-page">
      {/* 화면 제목(회사 이름), 5단계 중 어디인지, 면접이나 마감까지 며칠. 단계 칸을 누르면 그 단계 페이지로 */}
      <GoalHeader goal={goal} now={now} progress={progress} shown={view === 'stages' ? shown : null} onPick={pickStage} />
      {/* 최종 합격을 적은 그 순간 한 번: 일한 기록 남기기 소개 (켜기는 사용자가) */}
      <GoalHireIntro goal={goal} />
      {/* 막 만든 목표나 서류 합격(면접 날짜가 생김) 직후에는 면접까지 며칠과 기출, 첫 질문 버튼을 맨 위에 */}
      <FirstInterviewCard goal={goal} />
      {goal.archivedAt ? (
        <div className="archived-note">
          <span className="small">보관한 목표예요. 오늘 할 일에 나오지 않아요.</span>
          <button className="btn btn--sm" onClick={() => setGoalArchived(goal.id, false)}>
            다시 꺼내기
          </button>
        </div>
      ) : (
        // 지금 할 일: 햄스터와 말풍선, 이어서 하기와 30분 연습
        <section className={`goal-now ${rehearsalMain ? 'goal-now--eve' : ''}`} aria-label="지금 할 일">
          <span className="goal-now-ham" aria-hidden>
            <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={112} happy={allDone || rehearsalMain} equip={j.equip} />
          </span>
          <div className="goal-now-bubble" key={say.title}>
            <strong className="goal-now-title">{say.title}</strong>
            <p className="goal-now-sub">{say.sub}</p>
            <div className="goal-now-actions">
              {!ended && !rehearsalMain && !allDone && (view !== 'stages' || shown !== now) && (
                <button className="btn btn--sm goal-now-go" onClick={() => pickStage(now)}>
                  {nowIdx + 1}단계 열기 <ArrowRight size={15} />
                </button>
              )}
              {!ended && (
                <a className={`btn ${rehearsalMain ? 'btn--primary' : 'btn--sm btn--ghost'} rehearsal-btn`} href={`#/goal/${goal.id}/rehearsal`}>
                  <Mic size={16} /> 이 회사 면접 연습
                  <span className="small">30분</span>
                </a>
              )}
            </div>
            {/* 예전에 내가 한 말 한 줄은 따로 카드로 두지 않고 말풍선 안에 */}
            <RecallChip screen="goal" className="recall--goal recall--inbubble" ctx={{ screen: 'goal', goalId: goal.id }} />
          </div>
        </section>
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

      {/* 묶음 고르기: 단계별 준비와 서류와 공고 */}
      <div ref={tabsRef} className="seg seg--wide goal-tabs" role="tablist" aria-label="목표 화면 묶음">
        <button role="tab" aria-selected={view === 'stages'} className={view === 'stages' ? 'on' : ''} onClick={() => pickView('stages')}>
          단계별 준비
        </button>
        <button role="tab" aria-selected={view === 'docs'} className={view === 'docs' ? 'on' : ''} onClick={() => pickView('docs')}>
          서류와 공고
        </button>
      </div>

      {view === 'stages' ? (
        <section key={`stage-${shown}`} data-stage={shown} className={`goal-stage goal-stage--${stageState(shown)} goal-stage--in-${dir}`} aria-label={`${shownIdx + 1}단계 ${showing.title}`}>
          <header className="goal-stage-head">
            <span className="goal-stage-num" aria-hidden>
              {shownIdx + 1}
            </span>
            <div className="grow">
              <span className={`goal-stage-state goal-stage-state--${stageState(shown)}`}>{STATE_LABEL[stageState(shown)]}</span>
              <h2>{showing.title}</h2>
              <p className="muted small">{summary[shown] || showing.hint}</p>
            </div>
          </header>
          <div className="stage-body">
            {shown === 'research' && <ResearchStage goal={goal} onPosting={(postingText) => updateGoal({ postingText })} onNext={() => pickStage('compare')} />}
            {shown === 'compare' && <CompareStage goal={goal} cards={j.cards} />}
            {shown === 'prepare' && <PrepareStage goal={goal} quests={quests} />}
            {shown === 'practice' && <KnownQuestions goal={goal} onSave={(extraNotes) => updateGoal({ extraNotes })} />}
            {shown === 'practice' && <PracticeArea goal={goal} update={updateGoal} makeTarget={(extra) => targetOf(goal, extra)} start={tab} />}
            {shown === 'interview' && <InterviewPane goal={goal} update={updateGoal} start={stage === 'interview' ? tab : undefined} />}
          </div>
          {/* 한 단계씩 넘겨 보기 */}
          <nav className="goal-stage-nav" aria-label="단계 넘기기">
            {prev ? (
              <button className="goal-stage-step" onClick={() => pickStage(prev.key)}>
                <ArrowLeft size={18} aria-hidden />
                <span>
                  <span className="small muted">{shownIdx}단계</span>
                  <strong>{prev.title}</strong>
                </span>
              </button>
            ) : (
              <span />
            )}
            {next && (
              <button className="goal-stage-step goal-stage-step--next" onClick={() => pickStage(next.key)}>
                <span>
                  <span className="small muted">{shownIdx + 2}단계</span>
                  <strong>{next.title}</strong>
                </span>
                <ArrowRight size={18} aria-hidden />
              </button>
            )}
          </nav>
          {/* 알림 켜기와 구독 안내는 지금 단계에서만. 지난 단계와 다음 단계를 넘겨 볼 때는 내용만 */}
          {!ended && shown === now && <NotifyNudge goal={goal} />}
          {shown === now && <DemoNote what="이 회사 인재상과 공고에 맞춘 과제와 질문을 받아요" />}
        </section>
      ) : (
        <section key="docs" className="goal-docs" aria-label="서류와 공고">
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
          {/* 회사가 바라는 것과 내 스펙을 견주고 할 일을 골라 담기. 담은 할 일이 있으면 면접 단계에서도 진행도를 보여 준다 */}
          {!goal.archivedAt && ((!goal.interviewDate && goal.application?.status !== 'applied') || fitTrack.total > 0) && (
            <a className="card card--link cf-entry" href={`#/goal/${goal.id}/fit`}>
              <Compass size={20} aria-hidden />
              <span className="grow">
                <strong>이 회사에 맞추기</strong>
                <span className="muted small"> {fitTrack.total ? '담은 할 일 이어서 하기' : goal.fit?.plan ? '추천 할 일 골라 담기' : '회사가 바라는 것과 내 스펙 견줘 보기'}</span>
              </span>
              {fitTrack.total > 0 && (
                <span className="cf-entry-time small">{fitTrack.done === fitTrack.total ? '다 했어요' : `할 일 ${fitTrack.done}/${fitTrack.total}`}</span>
              )}
            </a>
          )}
          <DocWaitCard goal={goal} />
          <GoalResumeCard goal={goal} practice={!ended} main={docMain} />
          {/* 면접이나 서류 마감이 잡혔을 때만: 이 공고 요건을 지난달보다 몇 개 더 채웠는지 */}
          <GoalGrowthLine goal={goal} />
        </section>
      )}
    </div>
  );
}

/** 면접 보기 단계: 날짜와 방식, 준비 카드, 복기, 전형 일정을 한 번에 하나씩 */
function InterviewPane({ goal, update, start }: { goal: Goal; update: (patch: Partial<Goal>) => void; start?: string }) {
  const [part, setPart] = useState<InterviewPart | 'schedule'>(() => defaultInterviewPart(goal, start));
  const PARTS = [
    ['when', '날짜와 방식'],
    ['prep', '준비 카드'],
    ['after', '복기'],
    ['schedule', '전형 일정'],
  ] as const;
  return (
    <>
      <div className="seg seg--wide goal-parts" role="tablist" aria-label="면접 보기 묶음">
        {PARTS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={part === k} className={part === k ? 'on' : ''} onClick={() => setPart(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="goal-part" key={part}>
        {part === 'schedule' ? <GoalSchedule goal={goal} update={update} /> : <InterviewDay goal={goal} update={update} start={start} part={part} />}
      </div>
    </>
  );
}
