import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { docMismatches, shortQuestion, type AnswerRecord, type InterviewSession } from '@cc/core';
import { RetryPanel } from './QuestionReport.tsx';

/**
 * 결과 화면 위: 내 서류에 적힌 것과 내가 한 말이 다른 곳, 외운 글처럼 들린 답.
 * 문항 카드에 묻혀 있던 것을 위로 모으고, 그 자리에서 같은 질문에 다시 답한다.
 */
export function DocMismatch({ session, onRetried }: { session: InterviewSession; onRetried: (rec: AnswerRecord) => void }) {
  const list = docMismatches(session);
  const [open, setOpen] = useState<string | null>(null);
  if (!list.length) return null;
  return (
    <ul className="doc-mismatch">
      {list.map((m) => (
        <li key={m.first.questionId}>
          <span className="small muted">
            {m.n}번 질문, {shortQuestion(m.first.question.text, 32)}
          </span>
          {m.issues.map((c, i) => (
            <div key={i} className="dm-pair">
              <div>
                <b>내 서류</b> {c.documentSays}
              </div>
              <div>
                <b>내가 한 말</b> {c.answerSays}
              </div>
              {c.risk && <p className="small muted">{c.risk}</p>}
            </div>
          ))}
          {m.memorized && (
            <div className="dm-pair">
              <div>
                <b>외운 글처럼 들렸어요</b> {m.memorized}
              </div>
            </div>
          )}
          {m.fixed ? (
            <p className="dm-fixed small">
              <Check size={14} /> 다시 답한 답에서는 서류와 맞게, 내 말로 했어요
            </p>
          ) : m.latest?.feedback ? (
            <div className="dm-left small">
              <p className="muted">다시 답한 답에도 아직 남아 있어요.</p>
              {m.latest.feedback.consistencyIssues.map((c, i) => (
                <p key={i}>
                  <b>내 서류</b> {c.documentSays} <b>내가 한 말</b> {c.answerSays}
                </p>
              ))}
              {m.latest.feedback.spokenStyle.soundsMemorized && <p>{m.latest.feedback.spokenStyle.comment || '아직 외운 글처럼 들려요.'}</p>}
            </div>
          ) : null}
          {open === m.first.questionId ? (
            <RetryPanel
              base={m.latest ?? m.first}
              session={session}
              onDone={(rec) => {
                setOpen(null);
                if (rec) onRetried(rec);
              }}
            />
          ) : (
            !m.fixed && (
              <button className="btn btn--sm" onClick={() => setOpen(m.first.questionId)}>
                <RotateCcw size={15} /> 이 질문 다시 답하기
              </button>
            )
          )}
        </li>
      ))}
    </ul>
  );
}
