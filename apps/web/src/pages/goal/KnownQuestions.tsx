import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { Goal } from '@cc/core';

// ④ 면접 연습: 알고 있는 질문

/** 후기나 지인에게 들은 질문. 모의면접 질문에 함께 들어간다 */
export function KnownQuestions({ goal, onSave }: { goal: Goal; onSave: (text: string) => void }) {
  const [text, setText] = useState(goal.extraNotes);
  const [saved, setSaved] = useState(false);
  const dirty = text.trim() !== goal.extraNotes.trim();
  const save = () => {
    if (!dirty) return;
    onSave(text.trim());
    setSaved(true);
  };
  const count = goal.extraNotes.split('\n').filter((l) => l.trim()).length;
  return (
    <details className="known-qs" open={!!goal.extraNotes.trim() || undefined}>
      <summary>
        <span>알고 있는 질문</span>
        <span className="muted small">{count ? `${count}개` : '선택'}</span>
        <ChevronDown size={18} className="posting-chev" />
      </summary>
      <p className="small muted">면접 후기나 들은 질문이 있으면 한 줄에 하나씩 적어 주세요. 모의면접에 함께 나와요.</p>
      <textarea
        rows={3}
        value={text}
        placeholder="우리 회사에 지원한 이유는 무엇인가요?"
        onChange={(e) => {
          setText(e.target.value);
          setSaved(false);
        }}
        onBlur={save}
      />
      {dirty ? (
        <button className="btn btn--sm" onClick={save}>
          저장하기
        </button>
      ) : (
        saved && <span className="small muted">저장했어요</span>
      )}
    </details>
  );
}
