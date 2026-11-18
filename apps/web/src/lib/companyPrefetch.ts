import { useEffect, type RefObject } from 'react';
import { PREFETCH_CONCURRENCY, PREFETCH_PER_SCREEN, companyCacheKey, pickPrefetch, shouldPrefetch } from '@cc/core';
import { hasFreshCompany, logoName, logoUrl, prefetchCompany } from './company.ts';
import { readCompanyPicks } from './store.ts';

/**
 * 목록에 보이는 회사의 정보(그리고 줄에 로고가 없는 곳은 로고)를 뒤에서 미리 받아, 공고나 목표를 열자마자 회사 정보가 보이게 한다.
 * - 보이는 줄 먼저(IntersectionObserver), 그다음 위쪽 줄부터. 한 화면(주소)에서 12곳까지, 동시에 3개까지
 * - 화면 그리기를 막지 않게 한가할 때(requestIdleCallback, 없으면 setTimeout) 보낸다
 * - 이미 받은 것(메모리나 기기 저장)은 다시 받지 않는다. 데이터 절약 모드나 2g면 받지 않는다
 * - AI 회사 보고서는 비용이 들어서 미리 받지 않는다
 */

export interface PrefetchTarget {
  company: string;
  location?: string;
  url?: string;
  /** 줄에 로고를 그리지 않는 곳만 true (줄에 그리는 로고는 브라우저가 이미 받는다) */
  logo?: boolean;
}

interface Want {
  target: PrefetchTarget;
  pick: string | undefined;
  screen: string;
  visible: boolean;
  order: number;
  /** 이 회사를 보여 주는 줄 수 */
  refs: number;
}

const wants = new Map<string, Want>();
const started = new Set<string>();
const logos = new Set<string>();
let order = 0;
let running = 0;
let spent = 0;
let screen = '';
let scheduled = false;

const screenNow = () => (typeof location === 'undefined' ? '' : location.hash.split('?')[0] || '#/');
function syncScreen() {
  const now = screenNow();
  if (now === screen) return;
  screen = now;
  spent = 0;
  for (const [k, w] of wants) if (w.screen !== now) wants.delete(k);
}

const keyOf = (t: PrefetchTarget, pick: string | undefined) => companyCacheKey(t.company, pick, t.location ?? '') + (t.logo ? '\nlogo' : '');
const needsInfo = (w: Want) => w.pick !== 'none' && !hasFreshCompany(w.target.company, w.pick, w.target.location ?? '');
const logoKey = (t: PrefetchTarget) => `${logoName(t.company)}\n${t.url ?? ''}`;
const needsLogo = (w: Want) => !!w.target.logo && !!logoName(w.target.company) && !logos.has(logoKey(w.target));

function connection() {
  return (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  const run = () => {
    scheduled = false;
    pump();
  };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(run, { timeout: 1500 });
  else window.setTimeout(run, 250);
}

function loadLogo(t: PrefetchTarget): Promise<void> {
  logos.add(logoKey(t));
  return new Promise((resolve) => {
    const img = new Image();
    const end = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(end, 15_000);
    img.onload = end;
    img.onerror = end;
    img.src = logoUrl(logoName(t.company), t.url);
  });
}

async function work(w: Want) {
  // 한 회사의 일은 차례로 해서, 동시에 나가는 요청이 정해 둔 수를 넘지 않게 한다
  if (needsInfo(w)) await prefetchCompany(w.target.company, w.pick, w.target.location ?? '').catch(() => undefined);
  if (needsLogo(w)) await loadLogo(w.target);
}

function pump() {
  syncScreen();
  if (document.visibilityState === 'hidden' || !shouldPrefetch(connection())) return;
  const slots = Math.min(PREFETCH_CONCURRENCY - running, PREFETCH_PER_SCREEN - spent);
  if (slots <= 0) return;
  const list = [...wants].map(([key, w]) => ({ key, visible: w.visible, order: w.order }));
  const next = pickPrefetch(list, (key) => {
    const w = wants.get(key)!;
    return started.has(key) || (!needsInfo(w) && !needsLogo(w));
  }, slots);
  for (const key of next) {
    const w = wants.get(key)!;
    started.add(key);
    spent++;
    running++;
    void work(w).finally(() => {
      running--;
      schedule();
    });
  }
}

function add(t: PrefetchTarget, visible: boolean): string {
  syncScreen();
  const pick = readCompanyPicks()[t.company];
  const key = keyOf(t, pick);
  const w = wants.get(key);
  if (w) {
    w.refs++;
    w.visible ||= visible;
  } else wants.set(key, { target: t, pick, screen, visible, order: order++, refs: 1 });
  schedule();
  return key;
}
function drop(key: string) {
  const w = wants.get(key);
  if (w && --w.refs <= 0) wants.delete(key);
}

const watched = new Map<Element, string>();
const observer =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue;
            const w = wants.get(watched.get(e.target) ?? '');
            if (w) w.visible = true;
            observer!.unobserve(e.target);
          }
          schedule();
        },
        { rootMargin: '120px 0px' },
      );

/** 목록의 한 줄: 화면에 보이면 먼저 받는다 */
export function usePrefetchOnView(ref: RefObject<Element | null>, target: PrefetchTarget | null) {
  const company = target?.company ?? '';
  const loc = target?.location ?? '';
  const url = target?.url;
  const logo = !!target?.logo;
  useEffect(() => {
    const el = ref.current;
    if (!el || !company.trim()) return;
    const key = add({ company, location: loc, url, logo }, false);
    watched.set(el, key);
    observer?.observe(el);
    return () => {
      observer?.unobserve(el);
      watched.delete(el);
      drop(key);
    };
  }, [company, loc, url, logo]);
}

/** 몇 개 안 되는 카드 묶음(오늘 화면의 목표 카드): 위에서부터 받는다 */
export function usePrefetchList(targets: PrefetchTarget[]) {
  const sig = JSON.stringify(targets.map((t) => [t.company, t.location ?? '', t.url ?? '', !!t.logo]));
  useEffect(() => {
    const keys = targets.filter((t) => t.company.trim()).map((t) => add(t, false));
    return () => keys.forEach(drop);
  }, [sig]);
}
