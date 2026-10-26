import { ArrowLeft } from 'lucide-react';
import { compareOutcomes, outcomesByGoal } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { Coach } from '../components/Character.tsx';

const OUTCOME = { pass: '붙었어요', fail: '아쉬웠어요', waiting: '기다리는 중', none: '아직 면접 전' } as const;

/** 지원 결과 돌아보기: 회사마다 결과와 그 전까지의 연습 */
export function ResultsPage() {
  const j = useJourney();
  const list = outcomesByGoal(j.goals, j.sessions, j.quests);
  const cmp = compareOutcomes(list);
  return (
    <div className="page narrow">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>지원 기록</h1>
      <p className="muted">회사마다 결과와, 그 면접 전까지 얼마나 연습했는지 함께 봐요.</p>
      {list.length === 0 ? (
        <div className="empty card">
          <Coach pose="wave" size={100} />
          <p>목표를 정하고 면접을 보고 오면 여기에 기록이 쌓여요.</p>
          <a className="btn btn--primary" href="#/goal/new">
            목표 정하기
          </a>
        </div>
      ) : (
        <>
          <div className="stack">
            {list.map((x) => (
              <a key={x.goal.id} href={`#/goal/${x.goal.id}`} className={`card card--link result result--${x.outcome}`}>
                <div className="row spread">
                  <strong className="goal-name">{x.goal.company}</strong>
                  <span className={`outcome o-${x.outcome}`}>
                    {x.round ? `${x.round} ` : ''}
                    {OUTCOME[x.outcome]}
                  </span>
                </div>
                <div className="result-stats small">
                  <span>모의면접 {x.practice.sessions}번</span>
                  <span>끝낸 과제 {x.practice.questsDone}개</span>
                  {x.practice.sessions > 0 && <span>전달력 {x.practice.delivery}</span>}
                  {x.practice.content > 0 && <span>내용 {x.practice.content}</span>}
                </div>
              </a>
            ))}
          </div>
          <section className="card">
            <h2>붙은 면접과 아쉬웠던 면접, 무엇이 달랐을까요</h2>
            {cmp.ready ? (
              <table className="compare">
                <thead>
                  <tr>
                    <th />
                    <th>붙은 면접 전</th>
                    <th>아쉬웠던 면접 전</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['sessions', '모의면접 횟수'],
                      ['questsDone', '끝낸 과제'],
                      ['delivery', '전달력'],
                      ['content', '내용'],
                      ['fit', '회사 적합도'],
                    ] as const
                  ).map(([k, label]) => (
                    <tr key={k}>
                      <td>{label}</td>
                      <td>{cmp.pass![k]}</td>
                      <td>{cmp.fail![k]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">붙은 면접과 아쉬웠던 면접이 두 번씩 쌓이면 비교해 드려요. 앞으로 {cmp.need}번 더 기록하면 볼 수 있어요.</p>
            )}
            <p className="muted small">면접 결과는 연습 말고도 많은 것에 달려 있어요. 참고로만 봐 주세요.</p>
          </section>
        </>
      )}
    </div>
  );
}
