/**
 * 화면 곳곳의 움직임을 한곳에서 붙인다 (화면 코드를 고치지 않아도 되게).
 * - 탭(.seg): 고른 칸 뒤의 흰 판이 미끄러져 옮겨 간다
 * - 아래쪽 카드: 스크롤해서 보일 때 살짝 떠오른다 (처음부터 보이는 카드는 그대로)
 * - 앱 안에서는 버튼을 누를 때 가볍게 떨린다 (지원하는 기기만)
 * 움직임을 줄이도록 설정한 기기에서는 아무것도 하지 않는다.
 */

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// ───────── 탭: 미끄러지는 판 ─────────

function placeThumb(seg: HTMLElement) {
  const thumb = seg.querySelector<HTMLElement>(':scope > .seg-thumb');
  if (!thumb) return;
  const on = seg.querySelector<HTMLElement>(':scope > button.on, :scope > button[aria-selected="true"], :scope > [role="tab"][aria-selected="true"]');
  if (!on) {
    thumb.style.opacity = '0';
    return;
  }
  thumb.style.opacity = '1';
  thumb.style.width = `${on.offsetWidth}px`;
  thumb.style.height = `${on.offsetHeight}px`;
  thumb.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
}

const watched = new WeakSet<HTMLElement>();
const segResize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver((entries) => entries.forEach((e) => placeThumb(e.target as HTMLElement))) : null;
const segChange = new MutationObserver((records) => {
  const segs = new Set<HTMLElement>();
  for (const r of records) {
    const seg = (r.target as HTMLElement).closest?.('.seg') as HTMLElement | null;
    if (seg) segs.add(seg);
  }
  segs.forEach(placeThumb);
});

function enhanceSeg(seg: HTMLElement) {
  if (watched.has(seg)) return;
  watched.add(seg);
  const thumb = document.createElement('span');
  thumb.className = 'seg-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  seg.prepend(thumb);
  seg.classList.add('has-thumb');
  // 처음 자리는 움직이지 않고 놓는다
  thumb.style.transition = 'none';
  placeThumb(seg);
  requestAnimationFrame(() => requestAnimationFrame(() => (thumb.style.transition = '')));
  segResize?.observe(seg);
  segChange.observe(seg, { subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected'], childList: true });
}

// ───────── 스크롤하면 떠오르는 카드 ─────────

const REVEAL = '.card, .job-row, .goal-row, .stat, .task, .inbox-item';
const revealer =
  typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            e.target.classList.add('revealed');
            revealer!.unobserve(e.target);
          }
        },
        { rootMargin: '0px 0px -6% 0px' },
      )
    : null;

function enhanceReveal(el: HTMLElement) {
  if (!revealer || el.dataset.reveal) return;
  el.dataset.reveal = '1';
  // 처음부터 화면 안에 있는 것은 건드리지 않는다 (깜빡임 없게)
  if (el.getBoundingClientRect().top < window.innerHeight) return;
  if (el.closest('.sheet, .picker, [role="dialog"]')) return;
  el.classList.add('will-reveal');
  revealer.observe(el);
}

// ───────── 앱 안의 가벼운 떨림 ─────────

// 앱이 넣어 주는 Capacitor.Plugins.Haptics(@capacitor/haptics, platforms/mobile)를 쓴다. 웹은 @capacitor/core를 쓰지 않는다
type HapticsPlugin = { impact?: (o: { style: string }) => Promise<void>; selectionStart?: () => Promise<void>; selectionChanged?: () => Promise<void> };
function haptics(): HapticsPlugin | null {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { Haptics?: HapticsPlugin } } }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.Haptics ?? null;
}

/** 누름에 맞춘 가벼운 떨림. 앱 안에서 떨림 기능이 있을 때만 */
export function tap(kind: 'light' | 'select' = 'light') {
  const h = haptics();
  if (h) {
    // iOS는 selectionStart로 떨림 장치를 준비해야 selectionChanged가 떨린다
    const run = kind === 'select' && h.selectionChanged ? Promise.resolve(h.selectionStart?.()).then(() => h.selectionChanged?.()) : h.impact?.({ style: 'LIGHT' });
    void run?.catch(() => undefined);
    return;
  }
  // 안드로이드 앱(웹뷰)
  if (document.documentElement.classList.contains('native') && 'vibrate' in navigator) navigator.vibrate?.(6);
}

const TAPPABLE = '.btn, .seg button, .chip, .tabbar a, .look-pick, .choice, .pick, .mic';

// ───────── 화면 방향 ─────────

// 아래 탭 순서. 탭 안의 화면은 그 탭 자리로 본다
const TAB_OF: Record<string, number> = { home: 0, today: 0, goals: 1, goal: 1, jobs: 1, inbox: 1, practice: 2, interview: 2, debate: 2, roleplay: 2, aptitude: 2, personality: 2, games: 2, me: 3, settings: 3 };
const ROOTS = new Set(['home', 'today', 'goals', 'practice', 'me']);
const pathOf = (url: string) => (new URL(url).hash.replace(/^#\/?/, '') || 'home').split('/').filter(Boolean);

/** 어느 쪽으로 옮겨 가는지: 탭끼리는 왼쪽, 오른쪽, 안으로 들어가면 forward, 나오면 back */
export function navDirection(from: string[], to: string[]): 'tab-left' | 'tab-right' | 'forward' | 'back' | 'none' {
  const a = from[0] ?? 'home';
  const b = to[0] ?? 'home';
  if (ROOTS.has(a) && ROOTS.has(b) && from.length === 1 && to.length === 1) {
    const d = (TAB_OF[b] ?? 0) - (TAB_OF[a] ?? 0);
    return d > 0 ? 'tab-right' : d < 0 ? 'tab-left' : 'none';
  }
  // 다른 탭의 화면으로 넘어가면(목표에서 모의면접 방으로) 탭끼리처럼 옆으로
  const ta = TAB_OF[a];
  const tb = TAB_OF[b];
  if (ta !== undefined && tb !== undefined && ta !== tb) return tb > ta ? 'tab-right' : 'tab-left';
  const depth = (p: string[]) => (ROOTS.has(p[0] ?? 'home') ? 0 : 1) + p.length;
  return depth(to) > depth(from) ? 'forward' : depth(to) < depth(from) ? 'back' : 'forward';
}

// ───────── 다른 탭의 화면으로 넘어갈 때 ─────────

/** App이 듣는 이벤트. detail은 옮겨 갈 탭 키 ('practice' 같은), null이면 원래 탭으로 */
export const TAB_SWITCH_EVENT = 'cc:tab-switch';
/** 탭 줄의 판이 옮겨 가는 시간. 그다음에 화면을 넘긴다 */
const TAB_SWITCH_MS = 380;

/**
 * 탭 줄을 먼저 그 탭으로 옮기고, 판이 다 미끄러진 뒤에 run을 부른다.
 * 목표 화면에서 모의면접을 시작하면 아래 탭이 목표에서 연습으로 바뀌는 것이 보이게.
 * 탭 줄이 안 보이거나(넓은 화면, 방 안) 이미 그 탭이거나 움직임을 줄였으면 바로 부른다
 */
export function switchTabThen(tab: string, run: () => void) {
  const bar = document.querySelector<HTMLElement>('.tabbar');
  const shown = !!bar && getComputedStyle(bar).display !== 'none' && bar.getBoundingClientRect().width > 0;
  if (!shown || reduced() || bar!.querySelector(`a.on[href="#/${tab}"]`)) return run();
  tap('select');
  window.dispatchEvent(new CustomEvent(TAB_SWITCH_EVENT, { detail: tab }));
  const html = document.documentElement;
  html.dataset.tabSwitch = '1';
  const before = location.hash;
  window.setTimeout(() => {
    delete html.dataset.tabSwitch;
    run();
    // 떠나지 않기로 해서(녹음 중 확인 창) 화면이 그대로면 탭 줄도 제자리로
    window.setTimeout(() => location.hash === before && window.dispatchEvent(new CustomEvent(TAB_SWITCH_EVENT, { detail: null })), 0);
  }, TAB_SWITCH_MS);
}

// ───────── 시작 ─────────

let started = false;
export function startMotion() {
  if (started) return;
  started = true;
  if (document.documentElement.classList.contains('native')) {
    document.addEventListener(
      'pointerdown',
      (e) => {
        const t = (e.target as HTMLElement).closest?.(TAPPABLE) as HTMLButtonElement | null;
        if (t && !t.disabled) tap(t.matches('.seg button, .chip') ? 'select' : 'light');
      },
      { passive: true },
    );
  }
  if (reduced()) return;
  // React보다 먼저 들어 둔다: 새 화면이 그려질 때 방향을 알 수 있게
  window.addEventListener('hashchange', (e) => {
    document.documentElement.dataset.nav = navDirection(pathOf(e.oldURL), pathOf(e.newURL));
  });
  const scan = (root: ParentNode) => {
    root.querySelectorAll<HTMLElement>('.seg').forEach(enhanceSeg);
    root.querySelectorAll<HTMLElement>(REVEAL).forEach(enhanceReveal);
  };
  scan(document);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan(document);
    });
  }).observe(document.body, { childList: true, subtree: true });
}
