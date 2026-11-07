import { Sparkles } from 'lucide-react';
import { experienceFor, type Experience, type Goal } from '@cc/core';
import { setReturnGoal } from '../../lib/store.ts';
import { go } from '../../lib/router.ts';
import { Waiting } from '../../components/Waiting.tsx';
import { cancelPrep, runPrep, usePrep } from '../../lib/goalPrep.ts';

// ② 나와 비교하기

const COVERAGE_LABEL = { covered: '채웠어요', weak: '조금 약해요', none: '비어 있어요' } as const;


export function CompareStage({ goal, cards }: { goal: Goal; cards: Experience[] }) {
  const prep = usePrep(goal.id);
  const error = prep.error;
  if (!goal.research) return <p className="muted">회사부터 알아보면 비교할 수 있어요.</p>;
  const compare = () => void runPrep(goal.id, 'compare');
  if (prep.step === 'compare') return <Waiting text="공고 요건과 내 경험 카드를 하나씩 맞춰 보고 있어요. 1~2분 걸려요. 다른 화면에 가 있어도 괜찮아요." onCancel={() => cancelPrep(goal.id)} />;
  const titleOf = (id: string) => cards.find((c) => c.id === id)?.title;
  // 공고로 만든 목표면, 공고 목록에서 보여 준 "살릴 수 있는 경험"을 여기서도 이어 보여 준다
  const strength = goal.posting ? experienceFor({ role: goal.role, skills: goal.posting.skills ?? [], postingText: goal.postingText }, cards) : null;
  const findFor = () => {
    setReturnGoal(goal.id);
    go('me/discover');
  };
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {cards.length === 0 && (
        <div className="note">
          경험 카드가 아직 없어요. 비교는 할 수 있지만, <a href="#/me/discover">대화로 경험 찾기</a>를 먼저 하면 훨씬 정확해요.
        </div>
      )}
      {goal.roadmap ? (
        <>
          {strength && (
            <p className="strength-line">
              <Sparkles size={15} /> "{strength.title}" 경험을 살릴 수 있어요
            </p>
          )}
          <p className="muted small">공고 문장이 실제로 원하는 것을 풀어 보고, 내 경험과 맞춰 봤어요.</p>
          {!goal.roadmap.gaps.some((g) => g.tier === 'required') && goal.roadmap.gaps.length > 0 && (
            <p className="small muted">공고에 자격요건이 따로 적혀 있지 않아 모두 권장으로 보여 드려요.</p>
          )}
          <ul className="gaps">
            {goal.roadmap.gaps.map((g) => (
              <li key={g.target} className={`gap gap--${g.coverage}`}>
                {g.sourceQuote && <div className="quote small">“{g.sourceQuote}”</div>}
                <div className="gap-head">
                  {g.tier === 'required' && <span className="badge badge--req">필수</span>}
                  <strong>{g.meaning || g.target}</strong>
                  <span className={`cov cov--${g.coverage}`}>{COVERAGE_LABEL[g.coverage]}</span>
                </div>
                {g.cardIds.length > 0 ? (
                  <div className="small">내 경험: {g.cardIds.map(titleOf).filter(Boolean).join(', ')}</div>
                ) : (
                  <div className="gap-empty">
                    <span className="small muted">아직 보여 줄 경험이 없어요</span>
                    <button className="btn btn--sm" onClick={findFor}>
                      이 요건에 맞는 경험 찾기
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <button className="btn btn--ghost btn--sm" onClick={compare}>
            경험이 늘었으면 다시 비교하기
          </button>
        </>
      ) : (
        <button className="btn btn--primary" onClick={compare}>
          내 경험과 비교하기
        </button>
      )}
    </>
  );
}
