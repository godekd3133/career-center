import { ArrowLeft, Check, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { countChars, type Goal } from '@cc/core';
import { toast } from '../../lib/celebrate.ts';
import { useSettings } from '../../lib/store.ts';
import { startLetterPractice } from '../../lib/letterPractice.ts';
import { go } from '../../lib/router.ts';
import './formRewrite.css';
import { savedNote } from '../../lib/sync.ts';

/** 너무 짧으면 면접관이 물을 문장이 없다 */
const MIN_CHARS = 80;

/**
 * 내가 낸 자소서 붙여 넣기 (#/goal/<id>/letter).
 * 다른 곳에서 써서 이 회사에 낸 글을 그대로 붙여 넣는다. 고치지 않고 낸 그대로 둬야 면접관이 읽을 글과 같다.
 * 저장하면 자소서에서 나올 질문, 모의면접 질문, 답 평가가 이 글을 읽는다 (coverLetterText).
 */
export function SubmittedLetterPage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [text, setText] = useState(goal.submittedLetter?.text ?? '');
  const n = countChars(text).withSpaces;
  const save = () => {
    const before = goal.submittedLetter;
    // 글이 바뀌면 전에 뽑은 질문은 다른 글의 문장이라 지운다
    const changed = before?.text.trim() !== text.trim();
    update({ submittedLetter: { text: text.trim(), at: new Date().toISOString() }, ...(changed ? { docFollowUps: undefined, docReadiness: undefined } : {}) });
    toast('자소서를 붙였어요', `${goal.company} 면접 질문이 이 글을 읽어요`);
    go(`goal/${goal.id}/form`);
  };
  const remove = () => {
    const before = goal.submittedLetter;
    update({ submittedLetter: undefined, docFollowUps: undefined, docReadiness: undefined });
    setText('');
    toast('붙인 자소서를 뺐어요', '', { ms: 6000, action: { label: '되돌리기', run: () => update({ submittedLetter: before }) } });
  };
  return (
    <div className="page narrow form-rewrite">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>내가 낸 자소서 붙여 넣기</h1>
      <p className="muted">{goal.company}에 낸 글을 그대로 붙여 넣어 주세요. 면접관은 이 글을 읽고 물어봐요. 문장마다 나올 질문을 찾아 말로 답하게 도와 드릴게요.</p>
      <textarea className="fr-answer fr-paste" rows={14} value={text} placeholder="문항과 답을 그대로 붙여 넣어 주세요." onChange={(e) => setText(e.target.value)} aria-label={`${goal.company}에 낸 자소서`} />
      <p className="small muted">공백 포함 {n}자{n > 0 && n < MIN_CHARS ? `. 질문을 찾으려면 ${MIN_CHARS}자 넘게 넣어 주세요.` : ''}</p>
      <div className="row">
        <button className="btn btn--primary" disabled={n < MIN_CHARS} onClick={save}>
          <Check size={16} /> 이 글 붙이기
        </button>
        {goal.submittedLetter && (
          <button className="btn btn--ghost btn--sm" onClick={remove}>
            <Trash2 size={14} /> 붙인 글 빼기
          </button>
        )}
      </div>
      <p className="muted small">{savedNote()}</p>
    </div>
  );
}

/** 오늘 할 일의 "자소서 질문 답하기": 그 질문 하나로 바로 면접을 연다. 질문이 사라졌으면 자소서 화면으로 */
export function LetterAskStart({ goal, index }: { goal: Goal; index: number }) {
  const [settings] = useSettings();
  useEffect(() => {
    const item = goal.docFollowUps?.[index];
    if (item) startLetterPractice(goal, [{ item, index }], settings.provider, true);
    else window.location.replace(`#/goal/${goal.id}/form`);
  }, []);
  return null;
}
