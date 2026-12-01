/**
 * 기기 간 동기화에서 쓰는 순수 로직: 바이트 base64 변환과 저장 묶음 합치기.
 *
 * 합치는 규칙
 * - 목록(면접 기록, 목표, 과제 등)은 id로 합친다. 같은 id는 더 최근에 바뀐 쪽을 남긴다.
 * - 항목마다 시계(마지막으로 바뀌거나 지운 시각)를 둔다. 지운 항목은 gone 표시를 남겨 다른 기기에서 되살아나지 않게 한다.
 * - 시계가 없는 항목(이 규칙 전에 저장된 것)은 묶음 전체가 더 최근에 바뀐 쪽을 따른다.
 * - 목록이 아닌 값(설정, 꾸미기)은 묶음 전체가 더 최근에 바뀐 쪽이 이긴다. 프로필의 경험 카드처럼 객체 안 목록도 id로 합친다.
 * - 칸 이름으로 나눠 둔 객체(목표별 곤란한 질문, 공백기 답, 약점 지도)는 칸마다 시계를 두고 더 최근 쪽을 남긴다. 게임 최고 점수는 칸마다 큰 쪽.
 * - 목표와 면접 기록은 항목 안까지 나눠 합친다(MergeRule.fields). 두 기기가 같은 목표의 다른 칸(복기와 맞춘 자소서 등)을
 *   고쳐도 둘 다 남는다. 항목 안 목록은 열쇠(id 등)로, 나머지 칸은 칸마다 시계를 두고 더 최근 쪽.
 * - 꾸미기의 받은 아이템(owned, seen)은 글자 하나하나를 원소로 보는 집합으로 합친다(MergeRule.sets). 해바라기씨는
 *   기록에서 번 씨앗에서 owned 가격 합을 빼서 매번 다시 계산하므로(shop.ts seedBalance) 합집합이어도 두 번 세지 않는다.
 *
 * 시계 경로(Clocks의 열쇠)
 * - '' 또는 필드 이름: 그 목록의 id → 시계
 * - '*': 칸으로 나눈 객체의 칸 이름 → 시계
 * - '<항목 id>/<필드>': 항목 안 목록의 열쇠 → 시계. '<항목 id>/*': 항목의 칸 이름 → 시계.
 *   항목이 새로 생길 때는 찍지 않는다(처음 값이 기준). 그 뒤 바뀐 칸만 찍으므로 시계가 없는 칸은 가장 오래된 값으로 본다.
 * - '#<필드>': 집합 원소 → 시계
 * - '!pruned': 경로 → 걷어 낸 지운 표시 중 가장 늦은 시각(물때). 아래 pruneClocks 참고
 *
 * 지운 표시 보관
 * - 지운 표시는 400일 동안 둔다. 그보다 오래된 것은 걷어 내고, 경로마다 걷어 낸 가장 늦은 시각을 '!pruned'에 남긴다.
 * - 한쪽에만 있고 다른 쪽에 시계가 아예 없는 항목은, 그 항목의 시계(없으면 묶음 시각)가 다른 쪽 물때보다 오래됐으면
 *   다른 쪽이 예전에 지우고 표시를 걷어 낸 것으로 보고 되살리지 않는다. 400일 넘게 동기화하지 않은 기기에서
 *   그 전에 만든 항목은 이때 사라질 수 있지만, 오래 쉬던 기기가 지운 것을 되살리는 경우보다 드물다고 본다.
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
/** 시계 경로(맨 위 설명)마다 열쇠 → 시계 */
export type Clocks = Record<string, Record<string, ItemClock>>;

export interface BundleEntry {
  value: unknown;
  at: string;
  /** 이 항목 안 목록들의 항목별 시계. 경로 규칙은 맨 위 설명 */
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
  /**
   * 값이 칸 이름 → 값 객체일 때 칸마다 합치는 방법.
   * newer: 칸마다 시계(경로 SLOT_PATH)를 두고 더 최근에 바뀐 쪽, 지운 칸은 되살리지 않는다. max: 칸마다 큰 숫자
   */
  slots?: 'newer' | 'max';
  /**
   * 값 자체가 목록('')일 때 같은 id 항목을 칸마다 합친다. lists는 항목 안 목록 필드 → 그 목록 원소를 가를 열쇠 필드.
   * 목록이 아닌 칸은 칸마다 시계를 두고 더 최근 쪽.
   */
  fields?: { lists: Record<string, string> };
  /** 객체의 이 필드들은 글자 목록을 집합으로 합친다. 원소마다 시계를 두고 지운 원소는 되살리지 않는다 */
  sets?: string[];
}

/** 칸으로 나눈 객체의 칸별 시계가 들어가는 경로 */
export const SLOT_PATH = '*';
/** 걷어 낸 지운 표시의 물때가 들어가는 경로 */
export const PRUNED_PATH = '!pruned';
const setPath = (field: string) => `#${field}`;
const innerPath = (id: string, field: string) => `${id}/${field}`;
const fieldPath = (id: string) => `${id}/${SLOT_PATH}`;

const newestFirst = (field: string) => (a: Record<string, unknown>, b: Record<string, unknown>) => String(b[field] ?? '').localeCompare(String(a[field] ?? ''));

/** 목표 안에서 열쇠로 합칠 목록 */
const GOAL_LISTS: Record<string, string> = { debriefs: 'id', tailored: 'id', schedule: 'id', debates: 'id', roleplays: 'id', queuedQuestions: 'text' };
/** 면접 기록 안에서 합칠 목록: 질문은 id, 답은 질문 id */
const SESSION_LISTS: Record<string, string> = { questions: 'id', answers: 'questionId' };

/** 이 앱의 저장 키별 규칙 */
export const MERGE_RULES: Record<string, MergeRule> = {
  'cc.sessions.v1': { lists: [''], sort: newestFirst('createdAt'), cap: 50, fields: { lists: SESSION_LISTS } },
  'cc.goals.v1': { lists: [''], fields: { lists: GOAL_LISTS } },
  'cc.quests.v1': { lists: [''] },
  'cc.tests.v1': { lists: [''], sort: newestFirst('createdAt') },
  'cc.inbox.v1': { lists: [''], sort: newestFirst('at'), cap: 200 },
  'cc.savedjobs.v1': { lists: [''], cap: 100 },
  'cc.profile.v1': { lists: ['experiences', 'resumeDraft', 'pastLetters', 'resumeVersions'] },
  // 목표(또는 공백기)별 칸. 한 기기에서 고친 칸이 다른 기기의 다른 칸을 덮지 않게
  'cc.tough.v1': { lists: [], slots: 'newer' },
  'cc.gapAnswer.v1': { lists: [], slots: 'newer' },
  'cc.games.best.v1': { lists: [], slots: 'max' },
  // 약점 항목마다 칸
  'cc.weakness.v1': { lists: [], slots: 'newer' },
  // 받은 아이템은 집합으로. 나머지(모습, 입은 것)는 묶음 전체가 더 최근인 쪽
  'cc.avatar.v1': { lists: [], sets: ['owned', 'seen'] },
};

/** 지운 표시는 이 기간이 지나면 정리하고 물때만 남긴다 */
export const GONE_TTL_MS = 400 * 24 * 60 * 60 * 1000;

type Item = Record<string, unknown> & { id: string };
const hasId = (x: unknown): x is Item => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string';
const keyOf = (x: unknown, key: string): string | null => {
  if (!x || typeof x !== 'object') return null;
  const v = (x as Record<string, unknown>)[key];
  return typeof v === 'string' ? v : null;
};

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const slotsOf = (v: unknown): Record<string, unknown> => (isMap(v) ? v : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');

function listAt(value: unknown, path: string): unknown[] | null {
  const v = path ? (value && typeof value === 'object' ? (value as Record<string, unknown>)[path] : undefined) : value;
  return Array.isArray(v) ? v : null;
}

/** 항목의 칸들 (id와 항목 안 목록은 빼고, 비어 있는 칸도 뺀다) */
function plainFields(item: Record<string, unknown>, lists: Record<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(item)) if (k !== 'id' && !(k in lists) && v !== undefined) out.set(k, JSON.stringify(v));
  return out;
}

/**
 * 저장하기 전 값과 새 값을 비교해 시계를 고친다: 새로 생기거나 바뀐 항목은 at, 사라진 항목은 gone.
 * 시계를 바꿨으면 새 시계를, 아니면 null을 돌려준다.
 */
export function stampClocks(rule: MergeRule, prev: unknown, next: unknown, clocks: Clocks, at: string): Clocks | null {
  let changed = false;
  const out: Clocks = { ...clocks };
  const stamp = (path: string, before: Map<string, string>, after: Map<string, string>, keepEmpty = true) => {
    const c = { ...(out[path] ?? {}) };
    let touched = false;
    for (const [id, json] of after) {
      if (before.get(id) !== json || c[id]?.gone) {
        c[id] = { at };
        touched = true;
      }
    }
    for (const id of before.keys()) {
      if (!after.has(id)) {
        c[id] = { at, gone: true };
        touched = true;
      }
    }
    if (touched || keepEmpty || out[path]) out[path] = c;
    if (touched) changed = true;
  };
  const byKey = (list: unknown[], key = 'id') => {
    const m = new Map<string, string>();
    for (const x of list) {
      const k = keyOf(x, key);
      if (k !== null) m.set(k, JSON.stringify(x));
    }
    return m;
  };
  for (const path of rule.lists) stamp(path, byKey(listAt(prev, path) ?? []), byKey(listAt(next, path) ?? []));
  if (rule.slots === 'newer') {
    const bySlot = (v: unknown) => new Map(Object.entries(slotsOf(v)).map(([k, x]) => [k, JSON.stringify(x)]));
    stamp(SLOT_PATH, bySlot(prev), bySlot(next));
  }
  if (rule.fields) {
    const lists = rule.fields.lists;
    const before = new Map((listAt(prev, '') ?? []).filter(hasId).map((x) => [x.id, x]));
    for (const item of (listAt(next, '') ?? []).filter(hasId)) {
      const old = before.get(item.id);
      // 새로 생긴 항목은 처음 값이 기준이라 칸 시계를 찍지 않는다
      if (!old || JSON.stringify(old) === JSON.stringify(item)) continue;
      stamp(fieldPath(item.id), plainFields(old, lists), plainFields(item, lists), false);
      for (const [f, key] of Object.entries(lists)) stamp(innerPath(item.id, f), byKey(arr(old[f]), key), byKey(arr(item[f]), key), false);
    }
  }
  for (const f of rule.sets ?? []) {
    const els = (v: unknown) => new Map(strings(slotsOf(v)[f]).map((x) => [x, '1']));
    stamp(setPath(f), els(prev), els(next), false);
  }
  return changed ? out : null;
}

/** 항목 안 경로('<id>/...')의 항목 id */
const ownerOf = (path: string): string | null => {
  const i = path.lastIndexOf('/');
  return i > 0 ? path.slice(0, i) : null;
};

/**
 * 오래된 지운 표시를 걷어 내고, 경로마다 걷어 낸 가장 늦은 시각을 물때('!pruned')로 남긴다.
 * 지운 항목 안의 시계(목표 안 목록과 칸)는 항목의 지운 표시가 대신하므로 바로 걷어 낸다.
 */
export function pruneClocks(clocks: Clocks, now = Date.now()): Clocks {
  const out: Clocks = {};
  const marks: Record<string, ItemClock> = { ...(clocks[PRUNED_PATH] ?? {}) };
  const top = clocks[''] ?? {};
  for (const [path, c] of Object.entries(clocks)) {
    if (path === PRUNED_PATH) continue;
    const owner = ownerOf(path);
    if (owner !== null && top[owner]?.gone) {
      delete marks[path];
      continue;
    }
    const kept: Record<string, ItemClock> = {};
    for (const [id, v] of Object.entries(c)) {
      if (!v.gone || now - Date.parse(v.at) < GONE_TTL_MS) kept[id] = v;
      else if (!marks[path] || v.at > marks[path].at) marks[path] = { at: v.at };
    }
    out[path] = kept;
  }
  if (Object.keys(marks).length) out[PRUNED_PATH] = marks;
  return out;
}

const newer = (a: ItemClock | undefined, b: ItemClock | undefined): ItemClock | undefined => (!a ? b : !b ? a : b.at > a.at ? b : a);

function combineClocks(a: Record<string, ItemClock> = {}, b: Record<string, ItemClock> = {}): Record<string, ItemClock> {
  const out: Record<string, ItemClock> = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) out[id] = newer(a[id], b[id])!;
  return out;
}

/** 한쪽의 시계 하나와 그쪽 묶음 시각, 그쪽 물때 */
interface Side {
  c: Record<string, ItemClock>;
  at: string;
  pruned?: string;
}

/**
 * 한쪽에만 있고 다른 쪽엔 시계가 없는 항목을, 다른 쪽이 지우고 표시를 걷어 낸 것으로 볼지.
 * 이쪽 시계(없으면 묶음 시각)가 다른 쪽 물때보다 오래됐으면 그렇게 본다.
 */
const prunedAway = (id: string, own: Side, other: Side): boolean => !!other.pruned && !other.c[id] && (own.c[id]?.at ?? own.at) <= other.pruned;

/** 시계로 두 값 중 하나를 고른다. 'r'이면 다른 쪽 */
function choose(lt: string | undefined, rt: string | undefined, localWins: boolean): 'l' | 'r' {
  if (lt && rt && lt !== rt) return rt > lt ? 'r' : 'l';
  if (lt && !rt) return 'l';
  if (rt && !lt) return 'r';
  return localWins ? 'l' : 'r';
}

/** 목록 하나를 열쇠(key)로 합친다. localWins: 시계로 가를 수 없을 때 이쪽을 따를지. both: 양쪽에 다 있는 항목을 합치는 방법 */
function mergeList(
  local: unknown[],
  remote: unknown[],
  ls: Side,
  rs: Side,
  localWins: boolean,
  rule: Pick<MergeRule, 'sort' | 'cap'>,
  key = 'id',
  both?: (id: string, l: Record<string, unknown>, r: Record<string, unknown>, remoteWins: boolean) => unknown,
): { list: unknown[]; clocks: Record<string, ItemClock> } {
  const index = (list: unknown[]) => {
    const m = new Map<string, unknown>();
    for (const x of list) {
      const k = keyOf(x, key);
      if (k !== null && !m.has(k)) m.set(k, x);
    }
    return m;
  };
  const lMap = index(local);
  const rMap = index(remote);
  const clocks = combineClocks(ls.c, rs.c);

  const pick = (id: string): unknown | undefined => {
    if (clocks[id]?.gone) return undefined;
    const l = lMap.get(id);
    const r = rMap.get(id);
    if (l === undefined) return prunedAway(id, rs, ls) ? undefined : r;
    if (r === undefined) return prunedAway(id, ls, rs) ? undefined : l;
    const side = choose(ls.c[id]?.at, rs.c[id]?.at, localWins);
    if (both) return both(id, l as Record<string, unknown>, r as Record<string, unknown>, side === 'r');
    return side === 'r' ? r : l;
  };

  // 이기는 쪽 순서를 먼저, 다른 쪽에만 있는 항목은 뒤에 붙인다. 열쇠 없는 항목은 이기는 쪽 것만 남긴다
  const first = localWins ? local : remote;
  const second = localWins ? remote : local;
  const seen = new Set<string>();
  let list: unknown[] = [];
  for (const x of [...first, ...second]) {
    const k = keyOf(x, key);
    if (k === null) {
      if (first.includes(x)) list.push(x);
      continue;
    }
    if (seen.has(k)) continue;
    seen.add(k);
    const v = pick(k);
    if (v !== undefined) list.push(v);
  }
  if (rule.sort) list = [...list].sort((a, b) => rule.sort!(a as Record<string, unknown>, b as Record<string, unknown>));
  if (rule.cap && list.length > rule.cap) {
    const at = new Date().toISOString();
    for (const x of list.slice(rule.cap)) {
      const k = keyOf(x, key);
      if (k !== null) clocks[k] = { at, gone: true };
    }
    list = list.slice(0, rule.cap);
  }
  return { list, clocks };
}

/**
 * 양쪽에 다 있는 항목 하나를 칸마다 합친다 (MergeRule.fields).
 * 칸은 칸 시계로 더 최근 쪽, 시계로 못 가르면 항목 전체가 더 최근인 쪽. 항목 안 목록은 열쇠로 합친다.
 * 합친 칸 시계와 항목 안 목록 시계는 out에 넣는다.
 */
function mergeFields(
  id: string,
  l: Record<string, unknown>,
  r: Record<string, unknown>,
  remoteWins: boolean,
  lists: Record<string, string>,
  la: Clocks,
  ra: Clocks,
  lAt: string,
  rAt: string,
  out: Clocks,
): Record<string, unknown> {
  const winner = remoteWins ? r : l;
  const res: Record<string, unknown> = { ...winner };
  const fp = fieldPath(id);
  const lc = la[fp] ?? {};
  const rc = ra[fp] ?? {};
  const fc = combineClocks(lc, rc);
  for (const k of new Set([...Object.keys(l), ...Object.keys(r), ...Object.keys(fc)])) {
    if (k === 'id' || k in lists) continue;
    const side = choose(lc[k]?.at, rc[k]?.at, !remoteWins);
    const clock = side === 'r' ? rc[k] : lc[k];
    const v = side === 'r' ? r[k] : l[k];
    if (clock?.gone || v === undefined) delete res[k];
    else res[k] = v;
  }
  if (Object.keys(fc).length) out[fp] = fc;
  for (const [f, key] of Object.entries(lists)) {
    const p = innerPath(id, f);
    const ls: Side = { c: la[p] ?? {}, at: lAt, pruned: la[PRUNED_PATH]?.[p]?.at };
    const rs: Side = { c: ra[p] ?? {}, at: rAt, pruned: ra[PRUNED_PATH]?.[p]?.at };
    const merged = mergeList(arr(l[f]), arr(r[f]), ls, rs, !remoteWins, {}, key);
    if (Object.keys(merged.clocks).length) out[p] = merged.clocks;
    if (Array.isArray(l[f]) || Array.isArray(r[f])) {
      if (merged.list.length || Array.isArray(winner[f])) res[f] = merged.list;
      else delete res[f];
    }
  }
  return res;
}

/** 칸으로 나눈 객체를 칸마다 합친다 (MergeRule.slots) */
function mergeSlots(
  mode: 'newer' | 'max',
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  ls: Side,
  rs: Side,
  localWins: boolean,
): { value: Record<string, unknown>; clocks: Record<string, ItemClock> } {
  const clocks = combineClocks(ls.c, rs.c);
  const value: Record<string, unknown> = {};
  const ids = localWins ? [...Object.keys(local), ...Object.keys(remote)] : [...Object.keys(remote), ...Object.keys(local)];
  for (const id of new Set(ids)) {
    const l = local[id];
    const r = remote[id];
    if (mode === 'max') {
      const nums = [l, r].filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
      value[id] = nums.length ? Math.max(...nums) : localWins ? (l ?? r) : (r ?? l);
      continue;
    }
    if (clocks[id]?.gone) continue;
    if (l === undefined) {
      if (!prunedAway(id, rs, ls)) value[id] = r;
      continue;
    }
    if (r === undefined) {
      if (!prunedAway(id, ls, rs)) value[id] = l;
      continue;
    }
    value[id] = choose(ls.c[id]?.at, rs.c[id]?.at, localWins) === 'r' ? r : l;
  }
  return { value, clocks };
}

/** 글자 목록을 집합으로 합친다 (MergeRule.sets). 이기는 쪽 순서를 먼저 */
function mergeSet(local: string[], remote: string[], ls: Side, rs: Side, localWins: boolean): { list: string[]; clocks: Record<string, ItemClock> } {
  const clocks = combineClocks(ls.c, rs.c);
  const l = new Set(local);
  const r = new Set(remote);
  const list: string[] = [];
  for (const x of new Set(localWins ? [...local, ...remote] : [...remote, ...local])) {
    if (clocks[x]?.gone) continue;
    if (!r.has(x) && prunedAway(x, ls, rs)) continue;
    if (!l.has(x) && prunedAway(x, rs, ls)) continue;
    list.push(x);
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
  const la = local.items ?? {};
  const ra = remote.items ?? {};
  const side = (all: Clocks, entryAt: string, path: string): Side => ({ c: all[path] ?? {}, at: entryAt, pruned: all[PRUNED_PATH]?.[path]?.at });
  let value: unknown = localWins ? local.value : remote.value;
  if (!rule.lists.includes('')) value = value && typeof value === 'object' ? { ...(value as object) } : value;
  const items: Clocks = {};
  for (const path of rule.lists) {
    const fields = path === '' ? rule.fields?.lists : undefined;
    const both = fields ? (id: string, l: Record<string, unknown>, r: Record<string, unknown>, remoteWins: boolean) => mergeFields(id, l, r, remoteWins, fields, la, ra, local.at, remote.at, items) : undefined;
    const merged = mergeList(listAt(local.value, path) ?? [], listAt(remote.value, path) ?? [], side(la, local.at, path), side(ra, remote.at, path), localWins, rule, 'id', both);
    items[path] = merged.clocks;
    if (path === '') value = merged.list;
    else if (value && typeof value === 'object' && (listAt(local.value, path) || listAt(remote.value, path))) (value as Record<string, unknown>)[path] = merged.list;
  }
  if (rule.slots) {
    const merged = mergeSlots(rule.slots, slotsOf(local.value), slotsOf(remote.value), side(la, local.at, SLOT_PATH), side(ra, remote.at, SLOT_PATH), localWins);
    value = merged.value;
    if (rule.slots === 'newer') items[SLOT_PATH] = merged.clocks;
  }
  for (const f of rule.sets ?? []) {
    const p = setPath(f);
    const lv = slotsOf(local.value)[f];
    const rv = slotsOf(remote.value)[f];
    const merged = mergeSet(strings(lv), strings(rv), side(la, local.at, p), side(ra, remote.at, p), localWins);
    if (Object.keys(merged.clocks).length) items[p] = merged.clocks;
    if (isMap(value) && (Array.isArray(lv) || Array.isArray(rv))) value[f] = merged.list;
  }
  // 위에서 합치지 않은 시계(한쪽에만 있는 항목 안 시계, 물때)는 양쪽에서 더 최근 것을 들고 간다
  for (const path of new Set([...Object.keys(la), ...Object.keys(ra)])) if (!(path in items)) items[path] = combineClocks(la[path], ra[path]);
  // 지운 항목 안의 시계는 버린다 (항목의 지운 표시가 대신한다)
  const top = items[''] ?? {};
  for (const path of Object.keys(items)) {
    const owner = ownerOf(path);
    if (owner !== null && top[owner]?.gone) delete items[path];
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
