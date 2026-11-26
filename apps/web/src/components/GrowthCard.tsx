import { useEffect, useMemo } from 'react';
import { ChevronRight, TrendingUp } from 'lucide-react';
import { fitTrend, workLogDue } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { fitTargets, isWorking, recordFits, setWorking, useGrowth, weekQuestOf } from '../lib/growth.ts';
import '../growth.css';

/**
 * 나의 성장으로 가는 카드. 나 탭 위쪽과 오늘 화면 아래쪽에 하나씩 둔다.
 * 실제로 남긴 점수와 이번 주 할 일만 짚는다. 보여 줄 게 없으면 오늘 화면에서는 숨기고, 나 탭에서는 시작 한 줄을 보여 준다.
 */
export function GrowthCard({ place }: { place: 'me' | 'today' }) {
  const j = useJourney();
  const s = useGrowth();
  const targets = useMemo(() => fitTargets(j.goals, s, j.cards), [j.goals, s, j.cards]);
  // 경험 카드나 비교 결과가 바뀌면 점수를 남긴다 (하루 한 번까지)
  useEffect(() => recordFits(j.goals, j.cards), [j.goals, j.cards, s.watch]);
  const working = isWorking(s, j.goals);
  const logDue = workLogDue(working, s.logs);
  const week = weekQuestOf(s, j.quests);
  // 점수가 가장 많이 오른 곳 하나
  const moved = targets
    .map((t) => ({ t, trend: fitTrend(t.log) }))
    .filter((x) => x.trend?.from && x.trend.now > x.trend.from.score)
    .sort((a, b) => b.trend!.now - b.trend!.from!.score - (a.trend!.now - a.trend!.from!.score))[0];
  const watched = s.watch[0];

  const line = logDue
    ? '이번 주에 한 일을 1분만 남겨 봐요'
    : week?.status === 'accepted'
      ? `이번 주 하나: ${week.title}`
      : moved
        ? `${moved.t.company} ${moved.trend!.from!.label} ${moved.trend!.from!.score}점에서 지금 ${moved.trend!.now}점이 됐어요`
        : watched
          ? `${watched.company} 공고까지 얼마나 왔는지 볼 수 있어요`
          : '가고 싶은 공고를 담고 거기까지 자라는 걸 봐요';
  if (place === 'today' && !logDue && !week && !moved && !watched) return null;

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

/** 설정의 "일하는 중". 켜면 한 주에 한 번 이번 주에 한 일을 남기라고 알려 줘요 */
export function WorkingSetting() {
  const s = useGrowth();
  return (
    <label className="toggle">
      <input type="checkbox" checked={!!s.working} onChange={(e) => setWorking(e.target.checked)} />
      <span className="toggle-text">
        지금 일하고 있어요
        <span className="muted small">한 주에 한 번 이번 주에 한 일을 1분 남기라고 알려 드려요. 남긴 일은 경험 카드 초안이 돼요.</span>
      </span>
    </label>
  );
}
