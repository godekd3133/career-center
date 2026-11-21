import { HandCoins } from 'lucide-react';
import { isExperiencedStage } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import '../salaryTalk.css';

/** 연습 탭과 목표 면접 연습에서 여는 연봉 이야기 연습 입구. 경력직일 때만 보인다 */
export function SalaryTalkEntry({ goalId }: { goalId?: string }) {
  const j = useJourney();
  if (!isExperiencedStage(j.profile.careerStage)) return null;
  const goal = goalId ? j.goals.find((g) => g.id === goalId) : undefined;
  return (
    <a className="card card--link salary-entry" href={goalId ? `#/practice/salary/goal/${goalId}` : '#/practice/salary'}>
      <HandCoins size={22} aria-hidden />
      <span className="task-body">
        <strong>연봉 이야기 연습</strong>
        <span className="muted small">{goal ? `${goal.company} 대표나 인사 담당자가` : '대표나 인사 담당자가'} "지금 연봉은요?"라고 물으면 뭐라고 답할지, 두세 번 주고받으며 말로 연습해요.</span>
      </span>
    </a>
  );
}
