import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { afterSyncNudge, emptySyncNudge, syncNudgeDue, type SyncNudgeMemo } from '@cc/core';
import { useProfile } from '../lib/store.ts';
import { startSync, syncState } from '../lib/sync.ts';
import { toast } from '../lib/celebrate.ts';
import { go } from '../lib/router.ts';
import { Coach } from './Character.tsx';
import { Dialog, DialogCloseButton } from './Dialog.tsx';

/**
 * 경험 카드가 쌓였을 때 보관함(기기 간 동기화)을 켜 두자고 한 번 권한다.
 * 기록이 폰에만 있는 줄 알고 카드를 대충 만들지 않게. 두 번까지만 묻고, 묻는 기록은 이 기기에만 둔다.
 */

const MEMO_KEY = 'cc.syncNudge.v1';
/** 설정 화면의 동기화 칸이 이 표시를 보면 코드를 보여 주며 스스로 화면에 들어온다 */
export const SYNC_FOCUS_KEY = 'cc.sync.focus';

function readMemo(): SyncNudgeMemo {
  try {
    return { ...emptySyncNudge(), ...JSON.parse(localStorage.getItem(MEMO_KEY) || 'null') };
  } catch {
    return emptySyncNudge();
  }
}
function writeMemo(m: SyncNudgeMemo) {
  try {
    localStorage.setItem(MEMO_KEY, JSON.stringify(m));
  } catch {
    /* 저장 공간이 없으면 다음에 한 번 더 물을 뿐이다 */
  }
}

/** 다른 창이 떠 있으면 기다렸다가, 화면이 잠깐 조용해진 뒤에 연다 */
function useQuiet(): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    let calm = 0;
    const t = window.setInterval(() => {
      calm = document.querySelector('[role="dialog"][aria-modal="true"]') ? 0 : calm + 1;
      setQuiet(calm >= 3);
    }, 700);
    return () => window.clearInterval(t);
  }, []);
  return quiet;
}

export function SyncNudgeHost() {
  const [profile] = useProfile();
  const [memo, setMemo] = useState(readMemo);
  const [synced, setSynced] = useState(() => !!syncState());
  const [open, setOpen] = useState(false);
  const quiet = useQuiet();
  const cards = profile.experiences.length;
  useEffect(() => {
    const on = () => setSynced(!!syncState());
    window.addEventListener('cc-sync', on);
    return () => window.removeEventListener('cc-sync', on);
  }, []);
  const due = syncNudgeDue(cards, synced, memo);
  useEffect(() => {
    if (due && quiet && !open) setOpen(true);
  }, [due, quiet]);
  if (!open) return null;

  const done = (turnedOn: boolean) => {
    const next = afterSyncNudge(memo, cards, turnedOn);
    writeMemo(next);
    setMemo(next);
    setOpen(false);
  };
  const turnOn = async () => {
    try {
      if (!syncState()) await startSync();
      done(true);
      try {
        sessionStorage.setItem(SYNC_FOCUS_KEY, '1');
      } catch {
        /* 설정 화면에서 직접 코드 보기를 누르면 된다 */
      }
      toast('보관함을 켰어요', '코드를 따로 적어 두면 새 기기에서도 그대로 이어져요');
      go('me/settings/sync');
    } catch (e) {
      toast('보관함을 켜지 못했어요', (e as Error).message);
    }
  };

  return (
    <Dialog backdrop="sheet-wrap" className="sheet" label="보관함 켜기" onClose={() => done(false)} closeOnBackdrop>
      <span className="sheet-grip" aria-hidden />
      <DialogCloseButton className="sheet-x" label="나중에 하기">
        <X size={20} />
      </DialogCloseButton>
      <div className="sheet-head">
        <Coach pose="note" size={96} />
        <div>
          <h2>폰을 바꾸거나 앱을 지워도 카드가 남게 보관함을 켜 둘까요?</h2>
          <p className="muted">
            지금은 경험 카드 {cards}장이 이 기기에만 있어요. 켜면 이 기기에서 잠근 채로 일본 오사카에 있는 저희 서버(Oracle Cloud)에 올려 두어서 저희도 열어 볼 수 없고, 코드만 있으면 새 기기에서 그대로 이어서 쓸 수 있어요.
          </p>
        </div>
      </div>
      <div className="row">
        <button className="btn btn--primary" onClick={() => void turnOn()}>
          보관함 켜기
        </button>
        <button className="btn btn--ghost" onClick={() => done(false)}>
          나중에
        </button>
      </div>
    </Dialog>
  );
}
