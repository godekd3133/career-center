import { useEffect, useState } from 'react';
import { deviceId } from './notify.ts';

/**
 * 체험 모드 남은 횟수. 서버가 체험 요청마다 x-cc-trial 머리말로 알려 주고, 앱은 그 값을 기억해 안내에 쓴다.
 * engine: 이번 요청을 커리어센터 AI로 처리했으면 'ai', 예시로 보여 줬으면 'sample'
 */
export interface TrialInfo {
  inApp: boolean;
  limit: number;
  used: number;
  left: number;
  engine?: 'ai' | 'sample';
}

const KEY = 'cc.trial.v1';

export function readTrial(): TrialInfo | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null') as TrialInfo | null;
  } catch {
    return null;
  }
}

export function rememberTrial(info: TrialInfo) {
  try {
    localStorage.setItem(KEY, JSON.stringify(info));
  } catch {
    /* noop */
  }
  window.dispatchEvent(new CustomEvent('cc-trial'));
}

/** 서버 요청에 붙이는 기기 표시 (체험 횟수를 기기마다 세려고) */
export const deviceHeader = (): Record<string, string> => ({ 'x-cc-device': deviceId() });

export function useTrialInfo(enabled = true): TrialInfo | null {
  const [info, setInfo] = useState<TrialInfo | null>(readTrial);
  useEffect(() => {
    if (!enabled) return;
    const on = () => setInfo(readTrial());
    window.addEventListener('cc-trial', on);
    fetch('/api/trial', { headers: deviceHeader() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: TrialInfo | null) => d && rememberTrial({ ...readTrial(), ...d }))
      .catch(() => undefined);
    return () => window.removeEventListener('cc-trial', on);
  }, [enabled]);
  return info;
}
