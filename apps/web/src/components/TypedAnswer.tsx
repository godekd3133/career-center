import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { analyzeSpeech, type AnswerRecord, type InterviewQuestion } from '@cc/core';
import { DemoAnswerFill } from '../lib/demoSlots.ts';

/** 글로 쓴 답을 답변 기록으로 바꾼다. 쓰는 데 걸린 시간은 말하기 시간이 아니라서 시간 판정은 하지 않는다 */
export function typedRecord(question: InterviewQuestion, text: string, writingMs: number): AnswerRecord {
  const transcript = text.trim();
  // 시간 초과나 너무 짧음으로 잡히지 않게, 제한 시간의 절반을 쓴 것으로 둔다
  const durationMs = Math.round(question.timeLimitSec * 500);
  const measured = analyzeSpeech({ transcript, rawTranscript: transcript, durationMs, timeLimitSec: question.timeLimitSec, pauses: [], segments: [] });
  // 말하기에서만 의미 있는 판정(속도, 말버릇, 끊김, 시간)은 비워 둔다. 흐린 말끝만 글에서도 본다
  const metrics = { ...measured, timeStatus: 'ok' as const, overBySec: 0, paceStatus: 'ok' as const, fillers: [], fillerTotal: 0, fillerPerMin: 0, longPauses: 0, longestPauseSec: 0, startLatencySec: 0, notes: [] };
  return { questionId: question.id, question, transcript, rawTranscript: transcript, segments: [], pauses: [], durationMs: writingMs, metrics, typed: true };
}

/**
 * 글로 답하기. 마이크를 쓸 수 없거나 소리 내기 어려운 곳에서도 면접을 이어 갈 수 있게 한다.
 * 내용 평가와 꼬리질문은 말로 답할 때와 같고, 말버릇과 시간은 재지 않는다.
 */
export function TypedAnswer({
  onSubmit,
  onVoice,
  busy = false,
  compact = false,
  hint = true,
  placeholder = '면접관에게 말하듯 써 주세요. 상황, 내가 한 일, 결과 순서면 좋아요.',
  demoQuestion,
  demoRetry,
}: {
  onSubmit: (text: string, writingMs: number) => void;
  onVoice?: () => void;
  busy?: boolean;
  compact?: boolean;
  /** 아래 안내 한 줄. 위에 답하는 방법 고르기(AnswerModePick)가 같은 안내를 하면 끈다 */
  hint?: boolean;
  placeholder?: string;
  /** 체험판의 예시 답 넣기에만 쓴다 */
  demoQuestion?: string;
  demoRetry?: boolean;
}) {
  const [text, setText] = useState('');
  const started = useRef(Date.now());
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    started.current = Date.now();
    ref.current?.focus();
  }, []);
  const ok = text.trim().length >= 10;
  return (
    <div className={`typed-answer ${compact ? 'compact' : ''}`}>
      {DemoAnswerFill && <DemoAnswerFill question={demoQuestion} retry={demoRetry} onFill={setText} />}
      <textarea
        ref={ref}
        aria-label="답변 쓰기"
        rows={compact ? 4 : 6}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="typed-foot">
        <span className="muted small">{text.trim().length}자</span>
        <div className="row">
          {onVoice && (
            <button className="btn btn--ghost btn--sm" onClick={onVoice}>
              말로 답하기
            </button>
          )}
          <button className="btn btn--primary btn--sm" disabled={!ok || busy} onClick={() => onSubmit(text, Date.now() - started.current)}>
            <Send size={15} /> 답변 보내기
          </button>
        </div>
      </div>
      {!compact && hint && <p className="muted small">글로 답하면 내용 평가와 꼬리질문은 그대로 받고, 말버릇과 시간은 재지 않아요.</p>}
    </div>
  );
}
