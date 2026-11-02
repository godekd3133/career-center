import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { analyzeSpeech, type SpeechMetrics } from '@cc/core';
import { AnswerRecorder, micErrorMessage } from '../lib/recorder.ts';
import { transcribeAnswer } from '../lib/voice.ts';
import { avatarSrc } from './Character.tsx';

const QUESTION = '1분 자기소개 부탁드립니다.';
const LIMIT_SEC = 60;
/** 멈춤 버튼을 잊어도 이때는 끝낸다 */
const AUTO_STOP_MS = 90_000;

const PACE_TEXT: Record<SpeechMetrics['paceStatus'], string> = { ok: '듣기 좋아요', fast: '조금 빨라요', slow: '조금 느려요' };

/**
 * 시작 흐름의 1분 맛보기 면접. 질문 하나에 소리 내어 답하면 AI 없이 기기에서 말하기 습관을 잰다.
 * 녹음과 결과는 저장하지 않는다 (맛보기라서 성장 기록에도 넣지 않는다).
 */
export function SampleInterview({ look, onDone }: { look: string; onDone: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'rec' | 'reading' | 'done'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [metrics, setMetrics] = useState<SpeechMetrics | null>(null);
  const rec = useRef<AnswerRecorder | null>(null);
  // 화면을 떠나면 마이크와 음성 인식을 끈다
  useEffect(() => () => rec.current?.cancel(), []);

  const start = async () => {
    setError('');
    setElapsed(0);
    const r = new AnswerRecorder((u) => {
      setElapsed(u.elapsedMs);
      if (u.elapsedMs >= AUTO_STOP_MS) void stop();
    }, setError);
    rec.current = r;
    try {
      await r.start();
      setPhase('rec');
    } catch (e) {
      rec.current = null;
      setError(micErrorMessage(e));
      setPhase('idle');
    }
  };

  const stop = async () => {
    const r0 = rec.current;
    if (!r0) return;
    rec.current = null;
    setPhase('reading');
    const r = await r0.stop();
    const server = await transcribeAnswer(r.audio);
    if (r.speechStartMs < 0 && !server?.text) {
      setPhase('idle');
      setError('목소리가 잘 들리지 않았어요. 마이크 가까이에서 다시 말해 주세요.');
      return;
    }
    const transcript = (server?.text || r.transcript).trim();
    setMetrics(
      analyzeSpeech({
        transcript,
        rawTranscript: server?.text || r.rawTranscript,
        durationMs: r.durationMs,
        timeLimitSec: LIMIT_SEC,
        pauses: server?.segments.length ? server.pauses : r.pauses,
        segments: server?.segments.length ? server.segments : r.segments,
        verbatim: !!server?.text,
      }),
    );
    setPhase('done');
  };

  const sec = Math.floor(elapsed / 1000);
  const notes = metrics?.notes.slice(0, 2) ?? [];

  return (
    <div className="start-body">
      <div className="start-ask">
        <img className="start-ham" src={avatarSrc(look, 0)} alt="" />
        <div className="start-say">
          {phase === 'done' ? <p>잘했어요! 방금 답을 살펴봤어요.</p> : <p>마지막으로, 1분만 면접처럼 말해 볼까요?</p>}
          {phase !== 'done' && <p className="muted small">녹음은 저장하지 않아요. 말하는 습관만 바로 재 드려요.</p>}
        </div>
      </div>

      {phase !== 'done' && (
        <div className="sample-card">
          <span className="eyebrow">면접관 질문</span>
          <p className="sample-q">{QUESTION}</p>
          {phase === 'rec' && (
            <p className={`sample-timer ${sec > LIMIT_SEC ? 'over' : ''}`} aria-live="off">
              {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')} / 1:00
            </p>
          )}
          {phase === 'reading' && <p className="muted small">말한 걸 살펴보고 있어요</p>}
          {phase === 'rec' ? (
            <button className="mic mic--on" onClick={stop} aria-label="다 말했어요">
              <Square size={30} fill="currentColor" />
            </button>
          ) : (
            <button className="mic" onClick={start} disabled={phase === 'reading'} aria-label="답하기 시작">
              <Mic size={42} strokeWidth={2.4} />
            </button>
          )}
          <p className="muted small">{phase === 'rec' ? '다 말했으면 눌러 주세요' : '누르고 바로 말하면 돼요'}</p>
        </div>
      )}

      {error && <div className="alert">{error}</div>}

      {phase === 'done' && metrics && (
        <>
          <div className="sample-stats">
            <div>
              <span>말한 시간</span>
              <strong>{metrics.durationSec}초</strong>
              <em>{metrics.timeStatus === 'ok' ? '알맞아요' : metrics.timeStatus === 'over' ? '조금 길어요' : '조금 짧아요'}</em>
            </div>
            {metrics.measured && (
              <div>
                <span>말속도</span>
                <strong>{metrics.syllablesPerMin}</strong>
                <em>{PACE_TEXT[metrics.paceStatus]}</em>
              </div>
            )}
            <div>
              <span>2초 넘게 멈춤</span>
              <strong>{metrics.longPauses}번</strong>
              <em>{metrics.longPauses ? '줄일 수 있어요' : '없었어요'}</em>
            </div>
          </div>
          <ul className="sample-notes">
            {notes.length ? notes.map((n) => <li key={n}>{n}</li>) : <li>듣기 편하게 말했어요. 이 느낌 그대로 가면 돼요.</li>}
          </ul>
          <p className="muted small sample-more">모의면접에서는 답의 내용까지 보고, 회사에 맞춘 꼬리질문을 해 드려요.</p>
        </>
      )}

      <div className="start-actions">
        {phase === 'done' ? (
          <>
            <button className="btn btn--primary btn--lg btn--block" onClick={onDone}>
              다음
            </button>
            <button className="btn btn--ghost btn--block" onClick={start}>
              한 번 더 해 보기
            </button>
          </>
        ) : (
          <button className="btn btn--ghost btn--block" onClick={onDone} disabled={phase === 'rec' || phase === 'reading'}>
            다음에 할게요
          </button>
        )}
      </div>
    </div>
  );
}
