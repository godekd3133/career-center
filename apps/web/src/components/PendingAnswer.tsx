import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AnswerRecord, InterviewSession } from '@cc/core';
import { isPending, keyOf } from '../lib/pendingAnswers.ts';
import { pendingDevice, retryPendingNow } from '../lib/pendingResume.ts';

/** 기기가 연결돼 있는지. online, offline 이벤트로 바뀐다 */
function useOnline(): boolean {
  const [on, setOn] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

/** 면접 화면: 끊긴 동안 한 답이 있으면 한 줄로 알린다 */
export function OfflineLine({ session }: { session: InterviewSession }) {
  const waiting = session.answers.filter(isPending);
  if (!waiting.length) return null;
  const voice = waiting.some((a) => a.offlinePending?.stt);
  return (
    <p className="muted small offline-line" role="status">
      {voice ? '연결이 끊겨 녹음만 받아 뒀어요. 연결되면 이어서 볼게요.' : '연결이 끊겨 답만 받아 뒀어요. 연결되면 이어서 볼게요.'}
    </p>
  );
}

/**
 * 보고서 질문 카드: 끊긴 동안 한 답이면 기다리는 중이라고 보여 주고 "지금 다시 해 보기"를 둔다.
 * 녹음이 지워져 그만둔 답은 그 사실만 알린다
 */
export function PendingAnswerNote({ a, session }: { a: AnswerRecord; session: InterviewSession }) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const p = a.offlinePending;
  if (!p) return null;
  if (p.gaveUp) return <div className="note pending-note">{a.feedbackError || '연결이 끊긴 사이 한 답인데, 녹음이 남아 있지 않아 평가하지 못했어요.'}</div>;
  if (!isPending(a)) return null;
  const otherDevice = !!p.device && p.device !== pendingDevice();
  const retry = async () => {
    setBusy(true);
    setFailed('');
    try {
      const out = await retryPendingNow(session.id, keyOf(a));
      if (out === 'offline') setFailed('아직 연결되지 않았어요. 연결되면 저절로 이어서 볼게요.');
      else if (out === 'failed') setFailed('이번에도 받지 못했어요. 잠시 뒤에 다시 해 주세요.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="note pending-note" role="status">
      <p className="small">
        <strong>{p.stt ? '받아 적기와 평가를 기다리고 있어요.' : '평가를 기다리고 있어요.'}</strong>{' '}
        {otherDevice ? '녹음한 기기에서 열면 이어서 볼게요.' : online ? '연결이 끊긴 동안 한 답이에요.' : '연결이 끊긴 동안 한 답이에요. 연결되면 이어서 볼게요.'}
      </p>
      {failed && <p className="small">{failed}</p>}
      {!otherDevice && online && (
        <button className="btn btn--sm" disabled={busy} onClick={() => void retry()}>
          <RotateCcw size={14} /> {busy ? '다시 해 보고 있어요' : '지금 다시 해 보기'}
        </button>
      )}
    </div>
  );
}
