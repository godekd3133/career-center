/**
 * 링크로 처음 들어온 사람이 원래 가려던 곳.
 * 처음 열면 시작 흐름으로 보내는데, 다 마친 뒤 그 화면으로 보내려고 기억해 둔다.
 */
const NEXT_KEY = 'cc.startNext.v1';

/** 시작 흐름 앞에서 원래 가려던 주소 (예: jobs, goal/new). 없으면 null */
export function pendingRoute(): string | null {
  try {
    return localStorage.getItem(NEXT_KEY);
  } catch {
    return null;
  }
}

export function rememberRoute(path: string) {
  if (!path || path.startsWith('start') || path === 'home' || path === 'today') return;
  try {
    localStorage.setItem(NEXT_KEY, path);
  } catch {
    /* noop */
  }
}

export function clearPendingRoute() {
  try {
    localStorage.removeItem(NEXT_KEY);
  } catch {
    /* noop */
  }
}
