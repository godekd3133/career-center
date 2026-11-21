import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { localDay, namedParts, partOpen, taskSteps, type GoalEvent, type TaskCheck, type TaskPart, type TaskStep } from '@cc/core';
import { uid } from '../lib/store.ts';
import '../taskCheck.css';

/**
 * 과제 전형 기간 체크포인트 (과제 제출 일정 아래).
 * 과제 내용을 같이 만들지 않고, 세 번만 멈춰 세운다: 1일차 끝 문제 정의 한 문장, 2일차 아침 해결안과 잇기, 내기 직전 부분마다 확인.
 * 적은 글은 평가하지 않는다. 알림은 하루 한 번까지 (core taskCheck.ts).
 */
export function TaskCheckpoints({ event, onChange }: { event: GoalEvent; onChange: (task: TaskCheck | undefined) => void }) {
  const task = event.task;
  const [start, setStart] = useState(() => localDay());
  if (!task?.start) {
    return (
      <div className="task-check task-check--off">
        <p className="small">과제를 받은 날을 넣으면 마감까지 세 번 멈춰 볼 곳을 알려 드려요. 과제 내용은 같이 만들지 않아요.</p>
        <div className="row">
          <input type="date" value={start} max={event.date} onChange={(e) => setStart(e.target.value)} aria-label="과제를 받은 날" />
          <button className="btn btn--sm" disabled={!start || start > event.date} onClick={() => onChange({ start })}>
            체크포인트 켜기
          </button>
        </div>
      </div>
    );
  }
  const steps = taskSteps(event);
  const set = (patch: Partial<TaskCheck>) => onChange({ ...task, ...patch });
  return (
    <div className="task-check">
      <ol className="task-steps">
        {steps.map((s) => (
          <li key={s.key} className={`task-step ${s.done ? 'done' : s.due ? 'due' : ''}`}>
            <div className="task-step-head">
              <span className="task-dot" aria-hidden>
                {s.done ? <Check size={14} strokeWidth={3} /> : null}
              </span>
              <strong>{s.title}</strong>
              <span className="muted small task-when">{whenText(s)}</span>
            </div>
            <p className="small muted">{s.detail}</p>
            {s.key === 'problem' && <LineInput value={task.problem ?? ''} placeholder="예) 처음 쓰는 사람이 어디서 시작할지 몰라 첫날 그만둔다" label="문제 정의 한 문장" onSave={(v) => set({ problem: v, problemAt: v ? new Date().toISOString() : undefined })} />}
            {s.key === 'link' && (
              <>
                {task.problem?.trim() ? <blockquote className="task-quote small">{task.problem}</blockquote> : <p className="small task-warn">문제 정의부터 한 문장 적으면 잇기 쉬워요.</p>}
                <LineInput value={task.link ?? ''} placeholder="이 해결안은 위 문제를 이렇게 풀어요" label="해결안과 문제 잇기 한 줄" onSave={(v) => set({ link: v, linkAt: v ? new Date().toISOString() : undefined })} />
              </>
            )}
            {s.key === 'parts' && <PartsCheck task={task} set={set} />}
          </li>
        ))}
      </ol>
      <p className="muted small">적은 글은 평가하지 않아요. 알림은 하루 한 번까지 오고, 설정의 티 안 나게 알리기를 따라요.</p>
      <button className="link-btn small" onClick={() => onChange(undefined)}>
        체크포인트 끄기
      </button>
    </div>
  );
}

function whenText(s: TaskStep): string {
  const today = localDay();
  const day = s.date === today ? '오늘' : `${Number(s.date.slice(5, 7))}월 ${Number(s.date.slice(8, 10))}일`;
  return s.done ? '적었어요' : `${day} ${s.time}`;
}

/** 한 줄 입력. 칸을 떠날 때 저장한다 */
function LineInput({ value, placeholder, label, onSave }: { value: string; placeholder: string; label: string; onSave: (v: string) => void }) {
  const [text, setText] = useState(value);
  return <textarea rows={2} value={text} placeholder={placeholder} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() !== value.trim() && onSave(text.trim())} />;
}

function PartsCheck({ task, set }: { task: TaskCheck; set: (p: Partial<TaskCheck>) => void }) {
  const parts = task.parts ?? [];
  const named = namedParts(task);
  const open = named.filter(partOpen);
  const edit = (id: string, patch: Partial<TaskPart>) => set({ parts: parts.map((p) => (p.id === id ? { ...p, ...patch } : p)), checkedAt: undefined });
  return (
    <>
      {task.problem?.trim() && <blockquote className="task-quote small">{task.problem}</blockquote>}
      <ul className="task-parts">
        {parts.map((p) => (
          <li key={p.id} className={partOpen(p) ? 'open' : ''}>
            <input value={p.name} placeholder="부분 이름 (예: 홈 화면, 3번 장표)" aria-label="부분 이름" onChange={(e) => edit(p.id, { name: e.target.value })} />
            <input value={p.solves} placeholder="이 부분은 문제 정의의 어디를 해결해요?" aria-label="이 부분이 해결하는 것" onChange={(e) => edit(p.id, { solves: e.target.value })} />
            <button className="icon-only" onClick={() => set({ parts: parts.filter((x) => x.id !== p.id), checkedAt: undefined })} aria-label={`${p.name || '부분'} 지우기`}>
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="row task-parts-actions">
        <button className="btn btn--ghost btn--sm" onClick={() => set({ parts: [...parts, { id: uid(), name: '', solves: '' }], checkedAt: undefined })}>
          <Plus size={15} /> 부분 더하기
        </button>
        <button className="btn btn--sm" disabled={!named.length || open.length > 0 || !!task.checkedAt} onClick={() => set({ checkedAt: new Date().toISOString() })}>
          <Check size={15} /> {task.checkedAt ? '확인했어요' : '다 확인했어요'}
        </button>
      </div>
      {open.length > 0 && <p className="small task-warn">아직 못 이은 부분 {open.length}개: {open.map((p) => p.name.trim()).join(', ')}. 빼거나, 문제와 어떻게 이어지는지 한 줄 적어요.</p>}
    </>
  );
}
