import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';

/**
 * 말이나 글로 짧게 답하는 칸. 말로 답하면 받아 적은 글을 고친 뒤 보낸다.
 * 성과 숫자 털기, 연봉 이야기 연습, 내 경험을 1분 말로에서 쓴다. skipLabel을 주면 "지금은 몰라요" 같은 버튼이 붙는다
 */
export function SpokenAnswerBox({ onAnswer, placeholder, skipLabel, className = '', rows = 3 }: { onAnswer: (text: string, skipped: boolean) => void; placeholder: string; skipLabel?: string; className?: string; rows?: number }) {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [err, setErr] = useState('');
  const rec = useRef<AnswerRecorder | null>(null);
  useEffect(() => () => rec.current?.cancel(), []);

  const startRec = async () => {
    setErr('');
    const r = new AnswerRecorder((u) => setText((u.transcript + ' ' + u.interim).trim()), setErr);
    rec.current = r;
    try {
      await r.start();
      setRecording(true);
    } catch (e) {
      rec.current = null;
      setErr(`${micErrorMessage(e)} 글로 답해도 돼요.`);
    }
  };
  const stopRec = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setRecording(false);
    setHearing(true);
    try {
      const r = await r0.stop();
      const server = await transcribeAnswer(r.audio);
      const heard = (server?.text || r.transcript).trim();
      if (heard) setText(heard);
      else setErr('목소리가 잘 들리지 않았어요. 다시 말하거나 글로 적어 주세요.');
    } finally {
      setHearing(false);
    }
  };

  return (
    <div className={`card ${className}`}>
      <textarea rows={rows} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} disabled={recording || hearing} />
      {err && <p className="small alert">{err}</p>}
      <div className="row">
        {recording ? (
          <button className="btn btn--sm spoken-rec" onClick={stopRec}>
            <Square size={14} /> 다 말했어요
          </button>
        ) : (
          <button className="btn btn--sm" onClick={startRec} disabled={hearing}>
            <Mic size={15} /> {hearing ? '받아 적는 중' : '말로 답하기'}
          </button>
        )}
        <button className="btn btn--primary btn--sm" disabled={!text.trim() || recording || hearing} onClick={() => onAnswer(text, false)}>
          답하기
        </button>
        {skipLabel && (
          <button className="btn btn--ghost btn--sm" disabled={recording || hearing} onClick={() => onAnswer(text, true)}>
            {skipLabel}
          </button>
        )}
      </div>
    </div>
  );
}
