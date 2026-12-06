import { useMemo } from 'react';
import { TrendingUp } from 'lucide-react';
import { figureLines, openNumberChecks } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { readChecks } from '../lib/numberChecks.ts';
import '../numbers.css';

/** 긴 줄은 낱말이 끝나는 곳에서 자르고 말줄임표를 붙인다 */
function shortLine(text: string, max = 30) {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(' ', max);
  return `${text.slice(0, cut > max / 2 ? cut : max).replace(/[\s,.]+$/, '')}…`;
}

/** 연습 탭, 목표 면접 연습, 경험 카드 화면에서 여는 입구 */
export function NumberDrillEntry({ goalId }: { goalId?: string }) {
  const j = useJourney();
  const lines = useMemo(() => figureLines(j.profile), [j.profile.experiences, j.profile.resumeText]);
  const open = openNumberChecks(readChecks()).length;
  const sample = lines.find((l) => l.hasNumber) ?? lines[0];
  return (
    <a className="card card--link numbers-entry" href={goalId ? `#/practice/numbers/goal/${goalId}` : '#/practice/numbers'}>
      <TrendingUp size={22} aria-hidden />
      <span className="task-body">
        <strong>성과 숫자 털기</strong>
        <span className="muted small">
          {sample ? `"${shortLine(sample.text)}" 같은 줄을 면접관처럼 파고들어요. 어떤 품목이었는지부터 묻고 숫자는 마지막에 물어요.` : '이력서의 숫자 한 줄을 면접관처럼 파고들어요. 어떤 품목이었는지부터 묻고 숫자는 마지막에 물어요.'}
        </span>
        {open > 0 && <span className="small numbers-open">회사에서 확인할 숫자 {open}개</span>}
      </span>
    </a>
  );
}
