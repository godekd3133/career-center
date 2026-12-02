import { ArrowRight, Check } from 'lucide-react';
import { docJourney, type DocStepId } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import '../docJourney.css';

/**
 * 서류 만들기 세 걸음(경험 모으기, 공통 이력서, 공고 맞춤)을 한 줄로.
 * here: 지금 화면이 어느 걸음인지. 그 걸음은 강조하고, 지금 할 걸음이 다른 곳이면 그리로 가는 버튼을 단다
 */
export function DocJourneyBar({ here }: { here: DocStepId }) {
  const j = useJourney();
  const { steps, current } = docJourney(j.profile, j.goals);
  const next = steps.find((s) => s.id === current)!;
  // 지금 화면의 걸음을 다 했으면 다음 걸음으로 가자고 한다. 아직이면 이 화면에서 하던 걸 하면 된다
  const hereStep = steps.find((s) => s.id === here)!;
  const go = hereStep.done && current !== here ? next : null;
  return (
    <nav className="docj" aria-label="서류 만들기 순서">
      <ol className="docj-steps">
        {steps.map((s) => (
          <li key={s.id} className={`docj-step ${s.done ? 'done' : ''} ${s.id === here ? 'here' : ''} ${s.id === current && !s.done ? 'now' : ''}`}>
            <a href={s.href} aria-current={s.id === here ? 'step' : undefined}>
              <span className="docj-dot" aria-hidden>
                {s.done ? <Check size={12} strokeWidth={3} /> : null}
              </span>
              <span className="docj-text">
                <b>{s.label}</b>
                <span>{s.status}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
      {go && (
        <a className="btn btn--primary btn--sm docj-next" href={go.href}>
          {go.action} <ArrowRight size={15} />
        </a>
      )}
    </nav>
  );
}
