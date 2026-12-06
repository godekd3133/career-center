import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { careerLoop, type LoopStageId } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import '../careerLoop.css';

/**
 * 이 앱의 큰 고리(서류 만들기 → 모의면접 → 돌아보기)를 한 줄로. 돌아보기는 다시 서류로 이어진다.
 * here: 지금 화면이 어느 단계인지. 없으면 지금 할 단계만 강조한다.
 * withAction: 지금 할 단계로 가는 버튼을 단다 (그 화면에 주 버튼이 따로 없을 때만)
 * sessionId: 결과 화면에서 그 면접의 돌아보기를 보여 줄 때
 */
export function CareerLoopBar({ here, withAction = false, sessionId }: { here?: LoopStageId; withAction?: boolean; sessionId?: string }) {
  const j = useJourney();
  const { stages, current, rounds } = careerLoop(j.profile, j.goals, j.sessions, new Date(), sessionId);
  const next = stages.find((s) => s.id === current)!;
  return (
    <nav className="cloop" aria-label="준비 고리: 서류, 면접, 돌아보기">
      <ol className="cloop-steps">
        {stages.map((s, i) => (
          <li key={s.id} className={`cloop-step ${s.done ? 'done' : ''} ${s.id === here ? 'here' : ''} ${s.id === current ? 'now' : ''}`}>
            <a href={s.href} aria-current={s.id === here ? 'step' : undefined}>
              <span className="cloop-dot" aria-hidden>
                {s.done && s.id !== current ? <Check size={12} strokeWidth={3} /> : i + 1}
              </span>
              <span className="cloop-text">
                <b>{s.label}</b>
                <span>{s.status}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
      {(rounds > 0 || (withAction && current !== here)) && (
        <div className="cloop-foot">
          {rounds > 0 && (
            <span className="cloop-round small">
              <RotateCcw size={12} aria-hidden /> {rounds}바퀴 돌았어요
            </span>
          )}
          {withAction && current !== here && (
            <a className="btn btn--primary btn--sm cloop-next" href={next.href}>
              {next.action} <ArrowRight size={15} />
            </a>
          )}
        </div>
      )}
    </nav>
  );
}
