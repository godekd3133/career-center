/** 화면 테마: 밝게(기본), 어둡게, 기기 설정 따르기 */
export type Theme = 'light' | 'dark' | 'auto';
const KEY = 'cc.theme.v1';

export function readTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'dark' || t === 'auto' ? t : 'light';
  } catch {
    return 'light';
  }
}

const media = () => window.matchMedia?.('(prefers-color-scheme: dark)');

export function applyTheme(t: Theme = readTheme()) {
  const dark = t === 'dark' || (t === 'auto' && !!media()?.matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#14121f' : '#f4f3fa');
}

export function setTheme(t: Theme) {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* 저장이 안 돼도 이번 화면에는 적용 */
  }
  applyTheme(t);
  window.dispatchEvent(new CustomEvent('cc-theme', { detail: t }));
}

/** 기기 설정이 바뀌면 '자동'일 때만 따라간다 */
export function watchSystemTheme() {
  media()?.addEventListener?.('change', () => {
    if (readTheme() === 'auto') applyTheme('auto');
  });
}
