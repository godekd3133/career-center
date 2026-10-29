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

// 서버가 서명해 준 기기 토큰과, 지금 하고 있는 체험 일(모의면접, 토론 등)의 세션
const TOKEN_KEY = 'cc.trialToken.v1';
const SESSION_KEY = 'cc.trialSession.v1';

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** 서버 요청에 붙이는 기기 표시 (체험 횟수를 기기마다 세려고) */
export const deviceHeader = (): Record<string, string> => {
  const h: Record<string, string> = { 'x-cc-device': deviceId() };
  const token = readKey(TOKEN_KEY);
  const session = readKey(SESSION_KEY);
  if (token) h['x-cc-trial-token'] = token;
  if (session) h['x-cc-trial-session'] = session;
  return h;
};

/** 서버가 새 기기 토큰이나 체험 세션을 내려 주면 기억해 둔다 */
export function rememberTrialHeaders(res: Response) {
  try {
    const token = res.headers.get('x-cc-trial-token');
    const session = res.headers.get('x-cc-trial-session');
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (session) localStorage.setItem(SESSION_KEY, session);
  } catch {
    /* noop */
  }
}

// 남은 횟수는 체험 요청마다 머리말로도 오니, 서버에 직접 묻는 건 5분에 한 번이면 된다
let lastAsked = 0;
function refreshTrial() {
  if (Date.now() - lastAsked < 5 * 60_000) return;
  lastAsked = Date.now();
  fetch('/api/trial', { headers: deviceHeader() })
    .then((r) => {
      rememberTrialHeaders(r);
      return r.ok ? r.json() : null;
    })
    .then((d: TrialInfo | null) => d && rememberTrial({ ...readTrial(), ...d }))
    .catch(() => {
      lastAsked = 0;
    });
}

export function useTrialInfo(enabled = true): TrialInfo | null {
  const [info, setInfo] = useState<TrialInfo | null>(readTrial);
  useEffect(() => {
    if (!enabled) return;
    const on = () => setInfo(readTrial());
    window.addEventListener('cc-trial', on);
    refreshTrial();
    return () => window.removeEventListener('cc-trial', on);
  }, [enabled]);
  return info;
}
