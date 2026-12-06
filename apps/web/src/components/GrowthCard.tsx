import { useEffect, useMemo } from 'react';
import { ChevronRight, NotebookPen, TrendingUp } from 'lucide-react';
import { docFitScore, filledCount, fitGainLine, fitTrend, scheduledGoal, workLogDue, type Goal } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { answerHireIntro, fitTargets, hireIntroGoal, isWorking, recordFits, setWeeklyNotice, setWorking, useGrowth, weekQuestOf } from '../lib/growth.ts';
import '../growth.css';

/** 목표 하나가 공고 요건을 얼마나 채웠는지 한 줄 ("토스 공고 요건을 지난달보다 2개 더 채웠어요"). 요건 비교가 없으면 null */
function useGoalFitLine(goal: Goal | null): string | null {
  const j = useJourney();
  const s = useGrowth();
  return useMemo(() => {
    if (!goal) return null;
    const fit = docFitScore(goal, j.cards);
    if (!fit) return null;
    const line = fitGainLine(s.fit[goal.id] ?? [], { filled: filledCount(fit.rows), total: fit.rows.length });
    return line && line.replace('이 공고', `${goal.company} 공고`);
  }, [goal, j.cards, s.fit]);
}

/**
 * 나의 성장으로 가는 카드. 나 탭 위쪽과 오늘 화면 아래쪽에 하나씩 둔다.
 * 당겨 쓰는 순간에만 짚는다: 면접이나 서류 마감이 잡힌 목표가 있으면 그 공고 요건을 지난달보다 몇 개 더 채웠는지가 먼저.
 * 보여 줄 게 없으면 오늘 화면에서는 숨기고, 나 탭에서는 시작 한 줄을 보여 준다.
 * 최종 합격을 막 적었으면 오늘 화면에서는 이 카드 대신 "일한 기록 남기기" 소개를 한 번 보여 준다.
 */
export function GrowthCard({ place }: { place: 'me' | 'today' }) {
  const j = useJourney();
  const s = useGrowth();
  const targets = useMemo(() => fitTargets(j.goals, s, j.cards), [j.goals, s, j.cards]);
  // 경험 카드나 비교 결과가 바뀌면 점수를 남긴다 (하루 한 번까지)
  useEffect(() => recordFits(j.goals, j.cards), [j.goals, j.cards, s.watch]);
  const pulled = scheduledGoal(j.goals);
  const pulledLine = useGoalFitLine(pulled);
  const intro = hireIntroGoal(s, j.goals);
  const logDue = workLogDue(isWorking(s), s.logs);
  const week = weekQuestOf(s, j.quests);
  // 점수가 가장 많이 오른 곳 하나
  const moved = targets
    .map((t) => ({ t, trend: fitTrend(t.log) }))
    .filter((x) => x.trend?.from && x.trend.now > x.trend.from.score)
    .sort((a, b) => b.trend!.now - b.trend!.from!.score - (a.trend!.now - a.trend!.from!.score))[0];
  const watched = s.watch[0];

  if (place === 'today' && intro) return <HireLogIntro goal={intro} />;
  const line = pulledLine
    ? pulledLine
    : logDue
      ? '이번 주에 한 일을 1분만 남겨 봐요'
      : week?.status === 'accepted'
        ? `이번 주 할 일: ${week.title}`
        : moved
          ? `${moved.t.company} ${moved.trend!.from!.label} ${moved.trend!.from!.score}점에서 지금 ${moved.trend!.now}점이 됐어요`
          : watched
            ? `${watched.company} 공고까지 얼마나 왔는지 볼 수 있어요`
            : '가고 싶은 공고를 담고 거기까지 자라는 걸 봐요';
  if (place === 'today' && !pulledLine && !logDue && !week && !moved && !watched) return null;

  return <GrowthLink place={place} line={line} />;
}

function GrowthLink({ place, line }: { place: string; line: string }) {
  return (
    <a className={`card card--link growth-entry growth-entry--${place}`} href="#/me/growth">
      <TrendingUp size={22} aria-hidden className="growth-entry-icon" />
      <span className="grow">
        <strong>나의 성장</strong>
        <span className="small growth-entry-line">{line}</span>
      </span>
      <ChevronRight size={20} aria-hidden />
    </a>
  );
}

/** 목표 화면 아래쪽: 면접이나 서류 마감이 잡힌 목표면 이 공고 요건을 얼마나 더 채웠는지 한 줄 */
export function GoalGrowthLine({ goal }: { goal: Goal }) {
  const j = useJourney();
  const s = useGrowth();
  useEffect(() => recordFits(j.goals, j.cards), [j.goals, j.cards, s.watch]);
  const line = useGoalFitLine(scheduledGoal([goal]) ? goal : null);
  return line ? <GrowthLink place="goal" line={line} /> : null;
}

/** 최종 합격을 적은 그 순간 한 번: 일한 기록 남기기 소개. 켜기는 사용자가 고른다 */
export function HireLogIntro({ goal }: { goal: Pick<Goal, 'id' | 'company'> }) {
  return (
    <section className="card growth-entry growth-hire" aria-label="일한 기록 남기기">
      <NotebookPen size={22} aria-hidden className="growth-entry-icon" />
      <div className="grow stack">
        <strong>{goal.company}에서 한 일도 모아 둘 수 있어요</strong>
        <p className="small muted">켜 두면 나의 성장에서 한 주에 한 번 한 일을 1분 남기고, 경험 카드 초안으로 바꿔 드려요. 다음 이직 때 바로 꺼내 쓸 수 있어요.</p>
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={() => answerHireIntro(goal.id, true)}>
            일한 기록 남기기 켜기
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => answerHireIntro(goal.id, false)}>
            괜찮아요
          </button>
        </div>
      </div>
    </section>
  );
}

/** 목표 화면에서: 이 목표에 최종 합격을 적었고 아직 소개하지 않았을 때만 */
export function GoalHireIntro({ goal }: { goal: Goal }) {
  const j = useJourney();
  const s = useGrowth();
  const intro = hireIntroGoal(s, j.goals);
  return intro?.id === goal.id ? <HireLogIntro goal={intro} /> : null;
}

/** 설정의 "나의 성장": 주 1회 알림(기본 꺼짐)과 일하는 중 */
export function WorkingSetting() {
  const s = useGrowth();
  return (
    <>
      <label className="toggle">
        <input type="checkbox" checked={!!s.weekly} onChange={(e) => setWeeklyNotice(e.target.checked)} />
        <span className="toggle-text">
          일주일에 한 번 알려 주기
          <span className="muted small">꺼 두면 알림 없이 앱을 열 때만 보여 드려요. 켜면 키울 공고나 일한 기록이 있을 때 알림함에 한 주에 한 번 남겨요.</span>
        </span>
      </label>
      <label className="toggle">
        <input type="checkbox" checked={!!s.working} onChange={(e) => setWorking(e.target.checked)} />
        <span className="toggle-text">
          지금 일하고 있어요
          <span className="muted small">나의 성장에 한 주에 한 번 한 일을 1분 남기는 칸이 열려요. 남긴 일은 경험 카드 초안이 돼요.</span>
        </span>
      </label>
    </>
  );
}
