import { useEffect, useState } from 'react';
import { Coach } from './Character.tsx';

/** 1분이 지나면 아직 기다리는 중이라고 한 줄 덧붙인다 */
function useSlow(ms = 60_000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return slow;
}

const SLOW_NOTE = '조금 더 걸리고 있어요. 너무 오래 걸리면 멈추고 알려 드릴게요.';

/** AI를 기다리는 화면. 무엇을 하는지와 대략 걸리는 시간을 text에 담는다 */
export function Waiting({ text, onCancel, cancelLabel = '그만두기', size = 80 }: { text: string; onCancel: () => void; cancelLabel?: string; size?: number }) {
  const slow = useSlow();
  return (
    <div className="waiting" role="status">
      <Coach pose="think" size={size} />
      <div className="loader small" />
      <p>{text}</p>
      {slow && <p className="muted small">{SLOW_NOTE}</p>}
      <button className="btn btn--ghost btn--sm" onClick={() => onCancel()}>
        {cancelLabel}
      </button>
    </div>
  );
}

/** 버튼 자리에 들어가는 작은 대기 표시 */
export function InlineWaiting({ text, onCancel }: { text: string; onCancel: () => void }) {
  const slow = useSlow();
  return (
    <div className="waiting-inline" role="status">
      <span className="spinner-dot" aria-hidden />
      <span className="small">{slow ? `${text} 조금 더 걸리고 있어요.` : text}</span>
      <button className="link-btn small" onClick={() => onCancel()}>
        그만두기
      </button>
    </div>
  );
}
