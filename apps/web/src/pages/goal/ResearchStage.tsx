import { ChevronDown } from 'lucide-react';
import { PeerQuestions } from '../../components/PeerShare.tsx';
import { useState } from 'react';
import type { Goal } from '@cc/core';
import { InsightView } from '../../components/InsightView.tsx';
import { CompanyFactsPeek } from '../../components/CompanyCard.tsx';
import { Waiting } from '../../components/Waiting.tsx';
import { cancelPrep, runPrep, usePrep } from '../../lib/goalPrep.ts';
import { safeHref } from '../../lib/safeHref.ts';

// ① 회사 알아보기

/** 목표에 담긴 공고 본문. 펼쳐서 보고, 여러 직무가 섞였으면 고친다 */
function PostingBox({ goal, onPosting }: { goal: Goal; onPosting: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(goal.postingText);
  const [changed, setChanged] = useState(false);
  const prep = usePrep(goal.id);
  const save = () => {
    onPosting(text.trim());
    setEditing(false);
    setChanged(text.trim() !== goal.postingText.trim());
  };
  return (
    <details className="posting-box">
      <summary>
        <span>가져온 공고</span>
        <span className="muted small">{goal.postingText.length.toLocaleString()}자</span>
        <ChevronDown size={18} className="posting-chev" />
      </summary>
      {editing ? (
        <>
          <p className="small muted">다른 직무 내용이 섞였으면 지우고, 빠진 요건이 있으면 넣어 주세요.</p>
          <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="btn btn--primary btn--sm" disabled={!text.trim()} onClick={save}>
              저장하기
            </button>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setText(goal.postingText);
                setEditing(false);
              }}
            >
              그만두기
            </button>
          </div>
        </>
      ) : (
        <>
          <pre className="posting-text">{goal.postingText}</pre>
          <button
            className="btn btn--sm"
            onClick={() => {
              setText(goal.postingText);
              setEditing(true);
            }}
          >
            고치기
          </button>
        </>
      )}
      {changed && goal.roadmap && !prep.step && (
        <div className="note small">
          공고를 고쳤어요. 다시 비교하면 바뀐 요건으로 맞춰 봐요.{' '}
          <button
            className="link-btn"
            onClick={() => {
              setChanged(false);
              void runPrep(goal.id, 'compare');
            }}
          >
            다시 비교하기
          </button>
        </div>
      )}
    </details>
  );
}


export function ResearchStage({ goal, onPosting, onNext }: { goal: Goal; onPosting: (text: string) => void; onNext: () => void }) {
  const [paste, setPaste] = useState('');
  // 조사는 화면과 따로 돈다 (단계를 접거나 다른 화면에 가도 이어진다)
  const prep = usePrep(goal.id);
  const error = prep.error;
  const research = () => {
    // 붙여 넣은 공고가 있으면 함께 저장하고 알아본다
    if (!goal.postingText.trim() && paste.trim().length > 20) onPosting(paste.trim());
    void runPrep(goal.id, goal.research ? 'research' : undefined);
  };
  if (prep.step === 'research')
    return (
      <>
        <Waiting text={`${goal.company}의 채용 페이지와 공고를 살펴보고 있어요. 1~2분 걸려요. 끝나면 내 경험과 비교까지 이어서 해 둘게요. 다른 화면에 가 있어도 괜찮아요.`} onCancel={() => cancelPrep(goal.id)} />
        {/* AI를 기다리는 동안 공개된 회사 정보(직원 수, 재무)부터 보여 준다. AI를 쓰지 않는 조회라 주간 사용량에 들어가지 않는다 */}
        <CompanyFactsPeek company={goal.company} location={goal.posting?.location} />
      </>
    );
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {!!goal.postingText.trim() && <PostingBox goal={goal} onPosting={onPosting} />}
      {goal.research ? (
        <>
          {/* 알아본 것은 묶음마다 한 장씩 넘겨 본다 */}
          <InsightView insight={goal.research} company={goal.company} deck />
          {/* 이 회사 면접을 본 다른 지원자 5명 넘게 받은 질문 (나누기를 켠 사람의 것만) */}
          <PeerQuestions goal={goal} />
          <div className="row">
            {!goal.roadmap && (
              <button className="btn btn--primary" onClick={onNext}>
                나와 비교하기로 넘어가기
              </button>
            )}
            <button className="btn btn--ghost btn--sm" onClick={research}>
              다시 알아보기
            </button>
          </div>
        </>
      ) : (
        <>
          <p>회사가 어떤 사람을 찾는지 정리하면, 이후 질문과 과제가 모두 이 회사에 맞춰져요.</p>
          {!goal.postingText.trim() && (
            <div className="paste-box">
              <p className="small">
                <b>공고 본문이 아직 없어요.</b> 주요 업무와 자격요건을 붙여 넣으면 공고에 적힌 요건을 꼭 필요한 것으로 짚어 드려요.
                {goal.posting && (
                  <>
                    {' '}
                    <a href={safeHref(goal.posting.url) ?? undefined} target="_blank" rel="noreferrer">
                      원문 열기
                    </a>
                  </>
                )}
              </p>
              <textarea rows={4} value={paste} placeholder="공고 본문을 붙여 넣어 주세요" onChange={(e) => setPaste(e.target.value)} />
            </div>
          )}
          <button className="btn btn--primary" onClick={research}>
            {goal.company} 알아보기
          </button>
        </>
      )}
    </>
  );
}
