import { useEffect, useRef, useState } from 'react';

/**
 * AI 호출을 기다리는 동안의 상태. run에 넘긴 signal로 요청을 취소한다.
 * 화면을 떠나면 진행 중인 요청을 취소한다(StrictMode의 가짜 언마운트에서는 취소하지 않는다).
 */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ctrl = useRef<AbortController | null>(null);
  const pendingAbort = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (pendingAbort.current) clearTimeout(pendingAbort.current);
    return () => {
      // StrictMode는 언마운트 직후 바로 다시 마운트한다. 다시 마운트되지 않을 때만 취소한다
      pendingAbort.current = setTimeout(() => ctrl.current?.abort(), 0);
    };
  }, []);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    ctrl.current?.abort();
    const mine = new AbortController();
    ctrl.current = mine;
    setBusy(true);
    setError('');
    try {
      await fn(mine.signal);
    } catch (e) {
      // 이번 주 AI 몫을 다 쓴 것(RestError)은 따로 뜨는 창이 안내하므로 오류로 보여 주지 않는다
      if ((e as Error).name !== 'AbortError' && (e as Error).name !== 'RestError' && !mine.signal.aborted) setError((e as Error).message);
    } finally {
      if (ctrl.current === mine) setBusy(false);
    }
  };
  /** 기다리기를 그만둔다. message를 주면 다시 하기와 함께 보여 준다 */
  const cancel = (message = '') => {
    ctrl.current?.abort();
    setBusy(false);
    setError(message);
  };
  return { busy, error, run, cancel };
}
