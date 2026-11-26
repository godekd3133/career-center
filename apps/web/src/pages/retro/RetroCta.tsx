import { FINAL_ROUND, retroOutcome, type Debrief, type Goal } from '@cc/core';
import { Coach } from '../../components/Character.tsx';
import { go } from '../../lib/router.ts';
import './retro.css';

/**
 * 결과를 기록한 복기 아래에 붙는 돌아보기 버튼.
 * 합격인데 마지막 전형인지 모르면 "최종 합격이었어요"로 표시하게 한다.
 */
/** quiet: 바로 위에 다른 주 버튼(떨어진 뒤 다음으로 잇는 화면)이 있을 때 보조 버튼으로 낮춘다 */
export function RetroCta({ goal, debrief, update, quiet = false }: { goal: Goal; debrief: Debrief; update: (patch: Partial<Goal>) => void; quiet?: boolean }) {
  const ended = retroOutcome(goal);
  const latest = (goal.debriefs ?? []).slice().sort((a, b) => b.date.localeCompare(a.date))[0];
  if (debrief.id !== latest?.id) return null;

  if (!ended) {
    if (debrief.outcome !== 'pass' || debrief.round === FINAL_ROUND) return null;
    const markFinal = () => update({ debriefs: (goal.debriefs ?? []).map((d) => (d.id === debrief.id ? { ...d, final: true } : d)) });
    return (
      <button className="link-btn small" onClick={markFinal}>
        이번이 마지막 전형이었다면, 최종 합격으로 표시하기
      </button>
    );
  }

  const done = goal.retro?.debriefId === debrief.id;
  const pass = ended.outcome === 'pass';
  return (
    <div className="retro-cta">
      <Coach pose={pass ? 'cheer' : 'wave'} size={56} />
      <p>{done ? '이번 지원 돌아보기를 정리해 뒀어요.' : pass ? '어떻게 붙었는지 같이 정리해 둘까요?' : '다음엔 무엇만 바꾸면 될지 같이 돌아봐요.'}</p>
      <button className={quiet ? 'btn btn--sm' : 'btn btn--primary btn--sm'} onClick={() => go(`retro/${goal.id}`)}>
        {done ? '리포트 보기' : '이번 지원 돌아보기'}
      </button>
    </div>
  );
}
