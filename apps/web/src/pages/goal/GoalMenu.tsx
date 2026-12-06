import { Archive, Compass, FilePenLine, MoreHorizontal, Trash2, LayoutPanelTop, ArrowLeftRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Goal } from '@cc/core';
import { toast } from '../../lib/celebrate.ts';
import { removeGoal, restoreGoal, setGoalArchived } from '../../lib/store.ts';
import { Dialog, DialogCloseButton } from '../../components/Dialog.tsx';
import { go } from '../../lib/router.ts';
import { cancelPrep } from '../../lib/goalPrep.ts';

/** 목표 메뉴: 이 회사에 맞추기, 양식에 맞춰 쓰기, 공고에 맞춰 고치기, 보관하기, 지우기 */
export function GoalMenu({ goal }: { goal: Goal }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.goal-menu')) setOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  const archive = () => {
    setOpen(false);
    const on = !goal.archivedAt;
    setGoalArchived(goal.id, on);
    if (on) {
      toast('목표를 보관했어요', '목표 목록 아래에서 다시 꺼낼 수 있어요', { ms: 5000, action: { label: '되돌리기', run: () => setGoalArchived(goal.id, false) } });
      go('goals');
    }
  };
  const remove = () => {
    setAsking(false);
    cancelPrep(goal.id);
    const removed = removeGoal(goal.id);
    go('goals');
    if (removed) toast('목표를 지웠어요', `${goal.company} ${goal.role}`, { ms: 6000, action: { label: '되돌리기', run: () => restoreGoal(removed) } });
  };
  return (
    <div className="goal-menu">
      <button className="icon-btn btn btn--ghost btn--sm" aria-label="목표 메뉴" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MoreHorizontal size={20} />
      </button>
      {open && (
        <div className="goal-menu-list" role="menu">
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              go(`goal/${goal.id}/fit`);
            }}
          >
            <Compass size={17} /> 이 회사에 맞추기
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              go(`goal/${goal.id}/form`);
            }}
          >
            <FilePenLine size={17} /> 자소서 쓰기
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              go(`goal/${goal.id}/tailor`);
            }}
          >
            <ArrowLeftRight size={17} /> 공고에 맞춰 고치기
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              go(`goal/${goal.id}/portfolio`);
            }}
          >
            <LayoutPanelTop size={17} /> 맞춤 포트폴리오
          </button>
          <button role="menuitem" onClick={archive}>
            <Archive size={17} /> {goal.archivedAt ? '보관 풀기' : '보관하기'}
          </button>
          <button
            role="menuitem"
            className="danger"
            onClick={() => {
              setOpen(false);
              setAsking(true);
            }}
          >
            <Trash2 size={17} /> 목표 지우기
          </button>
        </div>
      )}
      {asking && (
        <Dialog backdrop="sheet-wrap" className="sheet confirm-sheet" label="목표 지우기" onClose={() => setAsking(false)} closeOnBackdrop>
          <span className="sheet-grip" aria-hidden />
          <h2>{goal.company} 목표를 지울까요?</h2>
          <p className="muted">회사 알아본 내용, 비교 결과, 담은 과제가 함께 지워져요. 모의면접 기록은 남아요.</p>
          <div className="sheet-actions">
            <DialogCloseButton className="btn btn--ghost grow">그만두기</DialogCloseButton>
            <button className="btn btn--danger grow" onClick={remove}>
              지우기
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
