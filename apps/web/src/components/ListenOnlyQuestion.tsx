import { Eye, Volume2 } from 'lucide-react';
import '../answerOptions.css';

/**
 * 질문 듣기만 하기: 질문 글 대신 자리만 남긴다. 실제 면접처럼 한 번 듣고 기억해서 답하는 연습.
 * 화면 읽기 프로그램은 질문을 그대로 읽되, 화면에서는 가려 두었다고 먼저 알린다.
 * 답하기 전에는 "다시 들려 주세요"(누를 때마다 한 번 읽고 횟수를 센다), 답한 뒤에는 "질문 펼쳐 보기"
 */
export function ListenOnlyQuestion({ text, answered, canReplay, replays, onReplay, onReveal }: { text: string; answered: boolean; canReplay: boolean; replays: number; onReplay: () => void; onReveal: () => void }) {
  return (
    <div className="q-hidden">
      <h1 className="sr-only">질문 글은 화면에서 가려 두었어요. 질문: {text}</h1>
      <div className="q-hidden-bars" aria-hidden>
        <span className="q-hidden-bar" />
        <span className="q-hidden-bar" />
      </div>
      <p className="muted small q-hidden-note" aria-hidden>
        {answered ? '답을 마쳤어요. 이제 질문을 펼쳐 볼 수 있어요.' : '질문을 듣고 기억해서 답해 보세요.'}
      </p>
      <div className="q-hidden-actions">
        {!answered && canReplay && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onReplay}>
            <Volume2 size={16} /> 다시 들려 주세요
          </button>
        )}
        {answered && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onReveal}>
            <Eye size={16} /> 질문 펼쳐 보기
          </button>
        )}
      </div>
      {!answered && replays > 0 && <p className="muted small q-hidden-note">{replays}번 다시 들었어요</p>}
    </div>
  );
}
