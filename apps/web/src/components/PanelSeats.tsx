import { UserRound } from 'lucide-react';
import { currentAsker, panelAskers, type InterviewQuestion } from '@cc/core';
import '../pt.css';

/**
 * 다대일 면접관 자리. 지금 묻는 사람을 크게 띄우고 이름표를 붙인다.
 * 목소리도 사람마다 다르다 (voice.ts askerVoice와 같은 순서)
 */
export function PanelSeats({ questions, index, speaking }: { questions: Pick<InterviewQuestion, 'askedBy'>[]; index: number; speaking: boolean }) {
  const askers = panelAskers(questions);
  if (askers.length < 2) return null;
  const now = currentAsker(questions, index);
  return (
    <div className="panel-seats" role="group" aria-label={`면접관 ${askers.length}명`}>
      {askers.map((who, i) => {
        const on = who === now;
        return (
          <div key={who} className={`seat seat--${i} ${on ? 'on' : ''} ${on && speaking ? 'talking' : ''}`} aria-current={on ? 'true' : undefined}>
            <span className="seat-face">
              <UserRound size={30} strokeWidth={2} />
            </span>
            <span className="seat-name">{who}</span>
            {on && <span className="seat-now">{speaking ? '묻는 중' : '지금 묻는 분'}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** 시작 전에 미리 알려 주기 */
export function PanelIntro({ questions }: { questions: Pick<InterviewQuestion, 'askedBy'>[] }) {
  const n = panelAskers(questions).length;
  if (n < 2) return null;
  return <p className="panel-intro">면접관 {n}명이 번갈아 물어요. 목소리도 사람마다 달라요.</p>;
}
