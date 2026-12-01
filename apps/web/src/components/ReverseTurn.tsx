import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { InterviewSession } from '@cc/core';
import { api } from '../lib/api.ts';
import { AnswerRecorder, micErrorMessage, speak, stopSpeaking, unlockAudio, type RecorderUpdate } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { Coach } from './Character.tsx';

/** 면접 끝 역질문 차례에 면접관이 하는 말 */
export const REVERSE_PROMPT = '마지막으로 궁금한 점 있으세요?';

/** 역질문 차례를 둘 면접인지. 질문 하나 연습, 운전 중, 전날 30분 연습, 영어 연습, 연습 탭 연습은 빼고 실제 면접처럼 한 모의면접만 */
export function wantsReverseTurn(s: InterviewSession): boolean {
  // AI 면접은 화면 속 AI에게 되묻는 차례가 없다
  return !s.single && !s.driving && !s.rehearsal && !s.drill && s.kind !== 'drill' && s.target.language !== 'en' && s.target.format !== 'ai' && s.answers.length > 0;
}

/**
 * 역질문 차례: 마지막에 지원자가 한 가지를 묻고 면접관이 답한다. 말로도 글로도 물을 수 있고, 없으면 넘긴다.
 * 말로 물으면 받아 적은 글을 칸에 넣어 고친 뒤 보낸다 (잘못 알아들은 채로 묻지 않게)
 */
export function ReverseTurn({
  session,
  speakOn,
  voice,
  keyterms,
  onDone,
  onFinish,
}: {
  session: InterviewSession;
  speakOn: boolean;
  /** 말로 답하는 중이면 마이크 버튼을 먼저 보여 준다 */
  voice: boolean;
  keyterms: string[];
  onDone: (turn: NonNullable<InterviewSession['reverseTurn']>) => void;
  onFinish: () => void;
}) {
  const turn = session.reverseTurn;
  const [text, setText] = useState('');
  const [state, setState] = useState<'ask' | 'rec' | 'hearing' | 'wait'>('ask');
  const [live, setLive] = useState<RecorderUpdate | null>(null);
  const [error, setError] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const style = session.target.interviewerStyle;

  useEffect(() => {
    if (!turn && speakOn) void speak(REVERSE_PROMPT, style);
    return () => {
      rec.current?.cancel();
      ctrl.current?.abort();
      stopSpeaking();
    };
  }, []);

  const startRec = async () => {
    unlockAudio();
    setError('');
    stopSpeaking();
    const r = new AnswerRecorder(setLive, setError, undefined, { bargeIn: true, maxMs: 60_000, onLimit: () => void stopRec() });
    r.language = session.target.language ?? 'ko';
    rec.current = r;
    try {
      await r.start();
      setState('rec');
    } catch (e) {
      rec.current = null;
      setError(`${micErrorMessage(e)} 글로 물어봐도 돼요.`);
    }
  };

  const stopRec = async () => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    setState('hearing');
    const out = await r.stop();
    const server = await transcribeAnswer(out.audio, session.target.language ?? 'ko', { keyterms }).catch(() => null);
    const heard = (server?.text || out.transcript).trim();
    setLive(null);
    setText(heard);
    setState('ask');
    if (!heard) setError('잘 듣지 못했어요. 한 번 더 말하거나 글로 적어 주세요.');
  };

  const ask = async () => {
    const question = text.trim();
    if (!question) return;
    unlockAudio();
    setError('');
    setState('wait');
    const c = new AbortController();
    ctrl.current = c;
    try {
      const { answer } = await api.reverseAnswer({ provider: session.provider, target: session.target, insight: session.insight, question: question.slice(0, 500), style }, c.signal);
      if (c.signal.aborted) return;
      onDone({ question, answer });
      if (speakOn) void speak(answer, style);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(`면접관 답을 받지 못했어요. ${(e as Error).message}`);
      setState('ask');
    }
  };

  const skip = () => {
    stopSpeaking();
    onDone({ skipped: true });
  };

  if (turn?.answer || turn?.skipped)
    return (
      <div className="room-center reverse-turn">
        <span className="room-coach">
          <Coach pose="think" size={150} />
        </span>
        {turn.answer ? (
          <>
            <p className="follow-heard">내 질문 "{turn.question}"</p>
            <p className="q-text reverse-answer">{turn.answer}</p>
          </>
        ) : (
          <h2>오늘 면접은 여기까지예요</h2>
        )}
        <p className="muted">{session.answers.length}개 질문에 답했어요. 결과를 정리해 볼까요?</p>
        <button className="btn btn--primary btn--lg" onClick={onFinish}>
          보고서 보기
        </button>
      </div>
    );

  return (
    <div className="room-center reverse-turn">
      <span className="room-coach">
        <Coach pose={state === 'rec' ? 'note' : 'think'} size={150} />
      </span>
      <div className="q-meta">역질문 차례</div>
      <h1 className="q-text">{REVERSE_PROMPT}</h1>
      <p className="muted small">회사나 팀에 궁금한 걸 하나 물어보세요. 없으면 넘겨도 돼요.</p>
      {state === 'rec' ? (
        <>
          <p className="live-transcript">
            {live?.transcript} <span className="interim">{live?.interim}</span>
            {!live?.transcript && !live?.interim && <span className="muted">듣고 있어요</span>}
          </p>
          <button className="mic mic--on" onClick={() => void stopRec()} aria-label="질문 끝내기">
            <Square size={30} fill="currentColor" />
          </button>
        </>
      ) : state === 'hearing' ? (
        <p className="muted">받아 적고 있어요</p>
      ) : state === 'wait' ? (
        <>
          <div className="loader small" />
          <p className="muted">면접관이 답을 생각하고 있어요</p>
        </>
      ) : (
        <>
          {voice && !text && (
            <button className="mic" onClick={() => void startRec()} aria-label="말로 물어보기">
              <Mic size={42} strokeWidth={2.4} />
            </button>
          )}
          <textarea className="reverse-input" rows={2} maxLength={500} value={text} aria-label="면접관에게 물어볼 것" placeholder="예: 입사하면 처음 석 달 동안 어떤 일을 맡게 되나요?" onChange={(e) => setText(e.target.value)} />
          <div className="row center">
            <button className="btn btn--primary" disabled={!text.trim()} onClick={() => void ask()}>
              물어보기
            </button>
            <button className="btn btn--ghost" onClick={skip}>
              없어요, 마칠게요
            </button>
          </div>
        </>
      )}
      {error && <div className="alert">{error}</div>}
    </div>
  );
}
