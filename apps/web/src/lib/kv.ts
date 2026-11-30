import Dexie, { type Table } from 'dexie';

/**
 * 기록 저장소 (store.ts가 쓴다). IndexedDB(Dexie)에 두고, 화면이 기다리지 않고 바로 읽도록 메모리에 한 벌 들고 있는다.
 * - localStorage(보통 5MB)보다 훨씬 많이 담는다. 면접 기록이 몇 달 쌓여도 넘치지 않게
 * - 쓰기는 메모리에 바로 반영하고 IndexedDB에는 순서대로 뒤에서 저장한다. 저장에 실패하면 메모리를 마지막으로 저장된 값으로 되돌리고 알린다
 * - 처음 열 때 localStorage에 있던 기록을 옮기고, 옮긴 뒤에는 localStorage에서 지운다
 * - IndexedDB를 못 쓰는 곳(일부 사생활 보호 모드)에서는 예전처럼 localStorage에 둔다
 * - 다른 탭에는 BroadcastChannel로 바뀐 값을 알린다
 */

interface Row {
  key: string;
  value: string;
}

class StoreDb extends Dexie {
  kv!: Table<Row, string>;
  constructor() {
    super('career-center');
    this.version(1).stores({ kv: 'key' });
  }
}

/** localStorage에서 옮겨 왔다는 표시. 옮긴 뒤 IndexedDB를 못 열면 빈 기록으로 보이지 않게 알리는 데도 쓴다 */
const MOVED_KEY = 'cc.kv.moved';

let mode: 'local' | 'idb' = 'local';
let db: StoreDb | null = null;
const mem = new Map<string, string>();
/** IndexedDB에 실제로 저장된 값. 저장에 실패하면 이 값으로 되돌린다 */
const saved = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cc-kv') : null;

type Listener = (key: string) => void;
const changedFromOutside = new Set<Listener>();
const failed = new Set<Listener>();

/** 다른 탭이 값을 바꿨을 때 */
export function onExternalChange(fn: Listener) {
  changedFromOutside.add(fn);
}
/** 뒤에서 저장하다 실패했을 때 (값은 이미 되돌렸다) */
export function onPersistFail(fn: Listener) {
  failed.add(fn);
}

/** 여러 키를 한 번에 저장한다. 한 트랜잭션이라 모두 저장되거나 모두 안 된다. 다른 탭에는 저장을 마친 뒤에 알린다 */
function persist(entries: [string, string | null][]): Promise<boolean> {
  let ok = false;
  queue = queue
    .then(async () => {
      await db!.transaction('rw', db!.kv, async () => {
        for (const [key, value] of entries) {
          if (value === null) await db!.kv.delete(key);
          else await db!.kv.put({ key, value });
        }
      });
      for (const [key, value] of entries) {
        if (value === null) saved.delete(key);
        else saved.set(key, value);
      }
      for (const [key, value] of entries) channel?.postMessage({ key, value });
      ok = true;
    })
    .catch((e) => {
      console.warn('저장 실패', e);
      for (const [key] of entries) {
        const back = saved.get(key);
        if (back === undefined) mem.delete(key);
        else mem.set(key, back);
      }
      for (const [key] of entries) failed.forEach((fn) => fn(key));
    });
  return queue.then(() => ok);
}

export const kv = {
  getItem(key: string): string | null {
    return mode === 'idb' ? (mem.get(key) ?? null) : localStorage.getItem(key);
  },
  /** localStorage처럼 꽉 차면 던진다 (IndexedDB는 뒤에서 저장해서 실패는 onPersistFail로 알린다) */
  setItem(key: string, value: string) {
    if (mode === 'local') return localStorage.setItem(key, value);
    mem.set(key, value);
    persist([[key, value]]);
  },
  removeItem(key: string) {
    if (mode === 'local') return localStorage.removeItem(key);
    mem.delete(key);
    persist([[key, null]]);
  },
  /**
   * 여러 키를 함께 바꾼다 (null은 지우기). IndexedDB에는 한 트랜잭션으로 저장한다.
   * localStorage로 돌 때 꽉 차면 던진다 (앞에서 이미 바꾼 키는 부른 쪽이 되돌린다)
   */
  setMany(entries: [string, string | null][]) {
    if (!entries.length) return;
    if (mode === 'local') {
      for (const [key, value] of entries) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
      return;
    }
    for (const [key, value] of entries) {
      if (value === null) mem.delete(key);
      else mem.set(key, value);
    }
    persist(entries);
  },
  /**
   * setMany와 같지만 디스크에 저장을 마칠 때까지 기다린다. 저장하지 못하면 던진다 (IndexedDB면 메모리는 이미 되돌렸다).
   * 백업 가져오기처럼 "다 저장됐어요"를 말하기 전에 쓴다
   */
  async setManyNow(entries: [string, string | null][]): Promise<void> {
    if (!entries.length) return;
    if (mode === 'local') return kv.setMany(entries);
    for (const [key, value] of entries) {
      if (value === null) mem.delete(key);
      else mem.set(key, value);
    }
    if (!(await persist(entries))) throw new Error('저장하지 못했어요');
  },
  keys(): string[] {
    if (mode === 'idb') return [...mem.keys()];
    const out: string[] = [];
    for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)!);
    return out;
  },
  /** 기다리고 있는 저장을 모두 마칠 때까지. 새로 불러오기 전에 부른다 (IndexedDB가 멈춰도 ms 뒤에는 넘어간다) */
  flush: (ms = 3000): Promise<void> => Promise.race([queue, new Promise<void>((r) => setTimeout(r, ms))]),
  get mode() {
    return mode;
  },
};

const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('IndexedDB가 응답하지 않아요')), ms))]);

/**
 * 앱을 그리기 전에 한 번 부른다. ours: 이 저장소로 옮길 localStorage 키인지.
 * 실패하면 localStorage로 돈다. 이미 옮긴 기기인데 열지 못했으면 true를 돌려줘서 화면이 알리게 한다
 */
export async function openStore(ours: (key: string) => boolean): Promise<{ unavailable: boolean }> {
  const moved = (() => {
    try {
      return localStorage.getItem(MOVED_KEY) === '1';
    } catch {
      return false;
    }
  })();
  if (typeof indexedDB === 'undefined') return { unavailable: moved };
  try {
    db = new StoreDb();
    await withTimeout(db.open(), 4000);
    const rows = await db.kv.toArray();
    for (const r of rows) {
      mem.set(r.key, r.value);
      saved.set(r.key, r.value);
    }
    // 처음 열면 localStorage에 있던 기록을 옮긴다 (IndexedDB에 이미 있는 키는 그쪽이 최신이다)
    const legacy: Row[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (ours(key) && !mem.has(key)) legacy.push({ key, value: localStorage.getItem(key)! });
    }
    if (legacy.length) {
      await db.kv.bulkPut(legacy);
      for (const r of legacy) {
        mem.set(r.key, r.value);
        saved.set(r.key, r.value);
      }
    }
    try {
      localStorage.setItem(MOVED_KEY, '1');
      for (const r of legacy) localStorage.removeItem(r.key);
    } catch {
      /* 옮긴 기록은 IndexedDB에 있다 */
    }
    mode = 'idb';
    // 브라우저가 공간이 모자랄 때 지우지 않도록 부탁한다 (허락은 브라우저가 정한다)
    void navigator.storage?.persist?.().catch(() => undefined);
    channel?.addEventListener('message', (e: MessageEvent<{ key: string; value: string | null }>) => {
      const { key, value } = e.data ?? {};
      if (typeof key !== 'string') return;
      if (value === null) {
        mem.delete(key);
        saved.delete(key);
      } else {
        mem.set(key, value);
        saved.set(key, value);
      }
      changedFromOutside.forEach((fn) => fn(key));
    });
    return { unavailable: false };
  } catch (e) {
    console.warn('IndexedDB를 열지 못해 이 기기 저장소(localStorage)를 써요', e);
    db = null;
    mode = 'local';
    return { unavailable: moved };
  }
}
