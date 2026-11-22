import { useState } from 'react';
import { Copy, FileCode2 } from 'lucide-react';
import { readmeSkeleton, splitReadmeParts, type Experience } from '@cc/core';
import { toast } from '../lib/celebrate.ts';
import '../readmeSkeleton.css';

/**
 * 포트폴리오 README의 "내가 맡은 부분" 뼈대. 경험 카드에 적힌 것만 쓰고, 없는 건 "(채울 것)"으로 비운다.
 * 맡은 부분 이름(전투 시스템, UI)을 적으면 부분마다 한 일 두세 줄 자리를 만든다. 개발 직무일 때만 보인다
 */
export function ReadmeSkeletonButton({ card }: { card: Experience }) {
  const [open, setOpen] = useState(false);
  const [parts, setParts] = useState('');
  const md = readmeSkeleton(card, splitReadmeParts(parts));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(md);
      toast('README 뼈대를 복사했어요', '(채울 것)만 채워 넣으면 돼요.');
    } catch {
      toast('복사하지 못했어요', '아래 글을 길게 눌러 직접 복사해 주세요.');
    }
  };
  if (!open)
    return (
      <button className="link-btn small readme-open" onClick={() => setOpen(true)}>
        <FileCode2 size={14} /> README 뼈대 만들기
      </button>
    );
  return (
    <div className="readme-sk">
      <label className="readme-sk-field small">
        맡은 부분
        <input value={parts} maxLength={120} placeholder="전투 시스템, UI" onChange={(e) => setParts(e.target.value)} />
      </label>
      <p className="muted small">카드에 적힌 것만 옮겼어요. 없는 건 (채울 것)으로 비워 뒀어요.</p>
      <pre className="readme-sk-md">{md}</pre>
      <div className="row">
        <button className="btn btn--sm btn--primary" onClick={() => void copy()}>
          <Copy size={14} /> 복사하기
        </button>
        <button className="btn btn--sm btn--ghost" onClick={() => setOpen(false)}>
          접기
        </button>
      </div>
    </div>
  );
}
