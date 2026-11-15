import { Keyboard, Mic } from 'lucide-react';
import '../rehearsal.css';

/**
 * 말로 답할지 글로 답할지 처음부터 고르게 한다.
 * 벽이 얇은 방이나 지하철처럼 소리 내기 어려운 곳에서도 연습할 수 있다는 걸 시작 전에 알 수 있게.
 */
export function AnswerModePick({ typed, onChange, compact = false }: { typed: boolean; onChange: (typed: boolean) => void; compact?: boolean }) {
  return (
    <div className={`answer-mode ${compact ? 'compact' : ''}`}>
      <div className="seg" role="radiogroup" aria-label="답하는 방법">
        <button role="radio" aria-checked={!typed} className={!typed ? 'on' : ''} onClick={() => onChange(false)}>
          <Mic size={16} /> 말로 답하기
        </button>
        <button role="radio" aria-checked={typed} className={typed ? 'on' : ''} onClick={() => onChange(true)}>
          <Keyboard size={16} /> 글로 답하기
        </button>
      </div>
      <p className="muted small">
        {typed ? '소리 내기 어려운 곳이라면 글로 답해도 돼요. 내용 평가는 똑같이 받고, 말버릇과 시간만 재지 않아요.' : '지하철이나 밤늦은 방처럼 소리 내기 어려운 곳이라면 글로 답해도 돼요.'}
      </p>
    </div>
  );
}
