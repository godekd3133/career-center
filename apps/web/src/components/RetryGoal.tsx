import { Square, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { retryTargets, targetHit, type AnswerRecord, type InterviewSession } from '@cc/core';
import { speak, stopSpeaking } from '../lib/voice.ts';
import '../answerOptions.css';

/**
 * 다시 답할 때 위에 고정하는 "이번에 넣을 것". 다듬은 답에서 첫 답에 없던 핵심 문장 한두 개를 짚고,
 * 다시 한 답(said)이 그걸 넣었는지 칠한다. 다듬은 답을 면접관 목소리로 들어 보고 따라 말할 수 있다.
 * final이 아니면(말하는 중) 넣은 것만 칠하고 빠진 것은 아직 표시하지 않는다
 */
export function RetryGoal({ base, session, said, final = false }: { base: AnswerRecord; session: InterviewSession; said?: string; final?: boolean }) {
  const improved = base.feedbackDisputed ? '' : (base.feedback?.improvedAnswer ?? '').trim();
  const targets = useMemo(() => retryTargets(base.transcript, improved), [base.transcript, improved]);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => void (playing && stopSpeaking()), [playing]);
  if (!improved) return null;

  const listen = async () => {
    if (playing) {
      stopSpeaking();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    try {
      await speak(improved, session.target.interviewerStyle, 0, session.target.language);
    } finally {
      setPlaying(false);
    }
  };
  const checked = said !== undefined && said.trim().length > 0;
  const hits = checked ? targets.filter((t) => targetHit(t, said)).length : 0;

  return (
    <div className="retry-goal" aria-label="이번에 넣을 것">
      <div className="retry-goal-head">
        <strong>{targets.length ? '이번에 넣을 것' : '다듬은 답'}</strong>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void listen()} aria-pressed={playing}>
          {playing ? <Square size={14} fill="currentColor" /> : <Volume2 size={15} />} {playing ? '멈추기' : '들어 보기'}
        </button>
      </div>
      {targets.length > 0 && (
        <ul className="retry-goal-list">
          {targets.map((t) => {
            const hit = checked && targetHit(t, said);
            const state = hit ? 'hit' : checked && final ? 'miss' : '';
            return (
              <li key={t.text} className={`retry-goal-item ${state}`}>
                <span className="retry-goal-tag">{hit ? '넣음' : state === 'miss' ? '빠짐' : '넣을 것'}</span>
                <span>{t.text}</span>
              </li>
            );
          })}
        </ul>
      )}
      {checked && final && targets.length > 0 && (
        <p className="small retry-goal-note" role="status">
          {hits === targets.length ? '넣을 것을 모두 넣었어요.' : hits ? `${targets.length}개 중 ${hits}개를 넣었어요.` : '이번엔 넣지 못했어요. 한 문장만 골라 다시 해 봐요.'}
        </p>
      )}
      <details>
        <summary className="small">다듬은 답 전체 보기</summary>
        <p className="improved small">{improved}</p>
      </details>
      <p className="muted small retry-goal-note">다듬은 답에는 내가 말하지 않은 사실이 들어갈 수 있어요. 내 경험에 맞게 바꿔 말해 보세요.</p>
    </div>
  );
}
