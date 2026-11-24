import { Mic, RotateCcw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { retryChanges, type AnswerRecord, type InterviewSession, type RetryTarget } from '@cc/core';
import { Compare, RetryPanel } from './QuestionReport.tsx';

/**
 * 결과 맨 위 "이것 하나만 고쳐 봐요" 안의 다시 답하기. 그 질문으로 바로 다시 답하고, 답하면 첫 시도와 나란히 보여 준다.
 * 오늘 할 일이나 연습 탭에서 들어오면(#/report/:id/retry) 열린 채로 시작한다
 */
export function TopRetry({ target, session, open, onOpen, onDone }: { target: RetryTarget; session: InterviewSession; open: boolean; onOpen: () => void; onDone: (r: AnswerRecord | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // 아래 주 버튼을 눌러 열었을 때도 보이게, 패널이 그려진 다음에 맨 위로 끌어온다
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => ref.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }), 80);
    return () => clearTimeout(t);
  }, [open]);
  const { first, n, latest } = target;
  // 글로 답했던 질문이면 이번엔 소리 내어 답하자고 권한다 (첫 면접을 글로 시작하는 기본값은 그대로)
  const voiceNext = first.typed && (!latest || latest.typed);
  const changes = latest ? retryChanges(first, latest) : [];
  const head = changes.find((c) => c.better) ?? null;
  const rest = changes.filter((c) => c !== head);
  return (
    // 다시 답하기 전 안내와 버튼은 PDF에서 빼고, 다시 답한 비교는 PDF에도 남긴다
    <div className={`top-retry ${latest ? 'top-retry--done' : 'rs-screen-only'}`} ref={ref}>
      {latest ? (
        <>
          <strong className="top-retry-head">{head?.text ?? `${n}번 질문에 다시 답했어요`}</strong>
          {rest.length > 0 && (
            <ul className="rh-changes">
              {rest.map((c) => (
                <li key={c.text} className={c.better ? 'up' : c.better === false ? 'down' : ''}>
                  {c.text}
                </li>
              ))}
            </ul>
          )}
          <Compare before={first} after={latest} />
        </>
      ) : (
        <>
          {/* 일반 문구 대신 이 답에서 잰 것을 그대로 짚는다 */}
          <strong className="top-retry-head">{voiceNext ? '이번엔 소리 내어 다시 답해 볼까요?' : target.reason ? `${n}번 질문에서 ${target.reason}` : '바꾼 대로 다시 답해 봐요'}</strong>
          <p className="small muted">
            {voiceNext
              ? `${n}번 질문은 글로 답했${target.reason ? `고 ${target.reason}` : '어요'}. 소리 내어 답하면 말버릇과 속도까지 재 드리고, 내용은 첫 시도와 비교해 드려요.`
              : '같은 질문에 다시 답하면 첫 시도와 나란히 비교해 드려요.'}
          </p>
          <p className="top-retry-q">{first.question.text}</p>
        </>
      )}
      {open ? (
        <RetryPanel base={latest ?? first} session={session} onDone={onDone} />
      ) : latest ? (
        <button className="btn btn--ghost btn--sm" onClick={onOpen}>
          <RotateCcw size={15} /> 한 번 더 답하기
        </button>
      ) : (
        <button className="btn btn--primary" onClick={onOpen}>
          {voiceNext ? <Mic size={16} /> : <RotateCcw size={16} />} {voiceNext ? '소리 내어 다시 답하기' : '이 질문 다시 답하기'}
        </button>
      )}
    </div>
  );
}
