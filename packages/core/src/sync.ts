/**
 * 기기 간 동기화에서 쓰는 순수 로직: 바이트 base64 변환과 저장 묶음 합치기.
 *
 * 합치는 규칙
 * - 목록(면접 기록, 목표, 과제 등)은 id로 합친다. 같은 id는 더 최근에 바뀐 쪽을 남긴다.
 * - 항목마다 시계(마지막으로 바뀌거나 지운 시각)를 둔다. 지운 항목은 gone 표시를 남겨 다른 기기에서 되살아나지 않게 한다.
 * - 시계가 없는 항목(이 규칙 전에 저장된 것)은 묶음 전체가 더 최근에 바뀐 쪽을 따른다.
 * - 목록이 아닌 값(설정, 꾸미기)은 묶음 전체가 더 최근에 바뀐 쪽이 이긴다. 프로필의 경험 카드처럼 객체 안 목록도 id로 합친다.
 */

/** 큰 바이트 배열도 스택을 넘치지 않게 8KB씩 나눠 base64로 바꾼다 */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x2000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  return btoa(bin);
}

export function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 항목 하나의 시계 */
export interface ItemClock {
  at: string;
  gone?: boolean;
}
/** 목록 이름(아래 ListPath)마다 id → 시계 */
export type Clocks = Record<string, Record<string, ItemClock>>;

export interface BundleEntry {
  value: unknown;
  at: string;
  /** 이 항목 안 목록들의 항목별 시계. 경로는 '' (값 자체가 목록) 또는 필드 이름 */
  items?: Clocks;
}
export type Bundle = Record<string, BundleEntry>;

/** 저장 키마다 id로 합칠 목록이 어디 있는지 */
export interface MergeRule {
  /** '' 는 값 자체가 목록, 그 밖에는 객체의 필드 이름 */
  lists: string[];
  /** 합친 뒤 정렬 (없으면 더 최근 쪽 순서를 따르고 나머지를 뒤에 붙인다) */
  sort?: (a: Record<string, unknown>, b: Record<string, unknown>) => number;
  /** 합친 뒤 남길 최대 개수 */
  cap?: number;
}

const newestFirst = (field: string) => (a: Record<string, unknown>, b: Record<string, unknown>) => String(b[field] ?? '').localeCompare(String(a[field] ?? ''));

/** 이 앱의 저장 키별 규칙 */
export const MERGE_RULES: Record<string, MergeRule> = {
  'cc.sessions.v1': { lists: [''], sort: newestFirst('createdAt'), cap: 50 },
  'cc.goals.v1': { lists: [''] },
  'cc.quests.v1': { lists: [''] },
  'cc.tests.v1': { lists: [''], sort: newestFirst('createdAt') },
  'cc.inbox.v1': { lists: [''], sort: newestFirst('at'), cap: 200 },
  'cc.savedjobs.v1': { lists: [''], cap: 100 },
  'cc.profile.v1': { lists: ['experiences', 'resumeDraft', 'pastLetters', 'resumeVersions'] },
};

/** 지운 표시는 이 기간이 지나면 정리한다 */
const GONE_TTL_MS = 180 * 24 * 60 * 60 * 1000;

type Item = Record<string, unknown> & { id: string };
const hasId = (x: unknown): x is Item => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string';

function listAt(value: unknown, path: string): unknown[] | null {
  const v = path ? (value && typeof value === 'object' ? (value as Record<string, unknown>)[path] : undefined) : value;
  return Array.isArray(v) ? v : null;
}

/**
 * 저장하기 전 값과 새 값을 비교해 시계를 고친다: 새로 생기거나 바뀐 항목은 at, 사라진 항목은 gone.
 * 시계를 바꿨으면 새 시계를, 아니면 null을 돌려준다.
 */
export function stampClocks(rule: MergeRule, prev: unknown, next: unknown, clocks: Clocks, at: string): Clocks | null {
  let changed = false;
  const out: Clocks = { ...clocks };
  for (const path of rule.lists) {
    const before = listAt(prev, path) ?? [];
    const after = listAt(next, path) ?? [];
    const prevById = new Map(before.filter(hasId).map((x) => [x.id, JSON.stringify(x)]));
    const nextIds = new Set<string>();
    const c = { ...(out[path] ?? {}) };
    for (const x of after) {
      if (!hasId(x)) continue;
      nextIds.add(x.id);
      const old = prevById.get(x.id);
      if (old === undefined || old !== JSON.stringify(x) || c[x.id]?.gone) {
        c[x.id] = { at };
        changed = true;
      }
    }
    for (const id of prevById.keys()) {
      if (!nextIds.has(id)) {
        c[id] = { at, gone: true };
        changed = true;
      }
    }
    out[path] = c;
  }
  return changed ? out : null;
}

/** 오래된 지운 표시를 걷어 낸다 */
export function pruneClocks(clocks: Clocks, now = Date.now()): Clocks {
  const out: Clocks = {};
  for (const [path, c] of Object.entries(clocks)) {
    out[path] = Object.fromEntries(Object.entries(c).filter(([, v]) => !v.gone || now - Date.parse(v.at) < GONE_TTL_MS));
  }
  return out;
}

const newer = (a: ItemClock | undefined, b: ItemClock | undefined): ItemClock | undefined => (!a ? b : !b ? a : b.at > a.at ? b : a);

/** 목록 하나를 id로 합친다. localWins: 시계로 가를 수 없을 때 이쪽을 따를지 */
function mergeList(
  local: unknown[],
  remote: unknown[],
  lc: Record<string, ItemClock>,
  rc: Record<string, ItemClock>,
  localWins: boolean,
  rule: MergeRule,
): { list: unknown[]; clocks: Record<string, ItemClock> } {
  const lMap = new Map(local.filter(hasId).map((x) => [x.id, x]));
  const rMap = new Map(remote.filter(hasId).map((x) => [x.id, x]));
  const clocks: Record<string, ItemClock> = {};
  for (const id of new Set([...Object.keys(lc), ...Object.keys(rc)])) clocks[id] = newer(lc[id], rc[id])!;

  const pick = (id: string): unknown | undefined => {
    const c = clocks[id];
    if (c?.gone) return undefined;
    const l = lMap.get(id);
    const r = rMap.get(id);
    if (l === undefined) return r;
    if (r === undefined) return l;
    const lt = lc[id]?.at;
    const rt = rc[id]?.at;
    if (lt && rt && lt !== rt) return rt > lt ? r : l;
    if (lt && !rt) return l;
    if (rt && !lt) return r;
    return localWins ? l : r;
  };

  // 이기는 쪽 순서를 먼저, 다른 쪽에만 있는 항목은 뒤에 붙인다. id 없는 항목은 이기는 쪽 것만 남긴다
  const first = localWins ? local : remote;
  const second = localWins ? remote : local;
  const seen = new Set<string>();
  let list: unknown[] = [];
  for (const x of [...first, ...second]) {
    if (!hasId(x)) {
      if (first.includes(x)) list.push(x);
      continue;
    }
    if (seen.has(x.id)) continue;
    seen.add(x.id);
    const v = pick(x.id);
    if (v !== undefined) list.push(v);
  }
  if (rule.sort) list = [...list].sort((a, b) => rule.sort!(a as Record<string, unknown>, b as Record<string, unknown>));
  if (rule.cap && list.length > rule.cap) {
    const at = new Date().toISOString();
    for (const x of list.slice(rule.cap)) if (hasId(x)) clocks[x.id] = { at, gone: true };
    list = list.slice(0, rule.cap);
  }
  return { list, clocks };
}

export interface MergeOptions {
  /** 새 기기를 코드로 이을 때: 시계로 가를 수 없으면 금고 쪽을 따른다 */
  preferRemote?: boolean;
}

/**
 * 같은 키의 이 기기 값과 금고 값을 합친다. 바뀌지 않았으면 null.
 * 돌려준 entry의 at은 두 쪽 중 더 최근 시각이다(합친 결과를 새로 바꾼 것으로 치지 않는다).
 */
export function mergeEntry(key: string, local: BundleEntry | undefined, remote: BundleEntry, opts: MergeOptions = {}): BundleEntry | null {
  if (!local) return remote;
  const rule = MERGE_RULES[key];
  const localWins = opts.preferRemote ? false : local.at >= remote.at;
  const at = local.at >= remote.at ? local.at : remote.at;
  if (!rule) {
    if (localWins) return null;
    return JSON.stringify(local.value) === JSON.stringify(remote.value) ? null : { value: remote.value, at };
  }
  let value: unknown = localWins ? local.value : remote.value;
  if (!rule.lists.includes('')) value = value && typeof value === 'object' ? { ...(value as object) } : value;
  const items: Clocks = {};
  for (const path of rule.lists) {
    const merged = mergeList(listAt(local.value, path) ?? [], listAt(remote.value, path) ?? [], local.items?.[path] ?? {}, remote.items?.[path] ?? {}, localWins, rule);
    items[path] = merged.clocks;
    if (path === '') value = merged.list;
    else if (value && typeof value === 'object' && (listAt(local.value, path) || listAt(remote.value, path))) (value as Record<string, unknown>)[path] = merged.list;
  }
  const sameValue = JSON.stringify(value) === JSON.stringify(local.value);
  const sameClocks = sameClockContent(items, local.items ?? {});
  if (sameValue && sameClocks) return null;
  return { value, at, items };
}

function sameClockContent(a: Clocks, b: Clocks): boolean {
  for (const path of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[path] ?? {};
    const y = b[path] ?? {};
    const ids = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const id of ids) if (x[id]?.at !== y[id]?.at || !!x[id]?.gone !== !!y[id]?.gone) return false;
  }
  return true;
}
