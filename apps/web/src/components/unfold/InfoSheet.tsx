import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog, DialogCloseButton } from '../Dialog.tsx';
import './unfold.css';

/**
 * 화면에 늘 펼쳐 둘 필요는 없는 자세한 내용을 아래에서 올라오는 창으로 보여 준다.
 * 끌어내리거나 바깥을 누르거나 Esc로 닫는다
 */
export function InfoSheet({ title, sub, onClose, children }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog backdrop="sheet-wrap" className="sheet info-sheet" label={title} onClose={onClose} closeOnBackdrop>
      <span className="sheet-grip" aria-hidden />
      <DialogCloseButton className="sheet-x">
        <X size={22} />
      </DialogCloseButton>
      <div className="sheet-head info-sheet-head">
        <div>
          <h2>{title}</h2>
          {sub && <p className="muted small">{sub}</p>}
        </div>
      </div>
      <div className="info-sheet-body">{children}</div>
    </Dialog>
  );
}
