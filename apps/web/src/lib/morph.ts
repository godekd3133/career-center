import type { Morph } from '@cc/core';

/**
 * 기기 안 형태소 분석 (Kiwi, Web Worker).
 * 서버에 형태소 분석기가 없을 때(운영 서버, 휴대폰 앱) 받아 적은 답과 자소서 글을 이 기기에서 낱말 조각과 품사로 나눈다.
 * - 모델(약 84MB)은 앱에 싣지 않고, 처음 한 번 서버(/api/models/kiwi/...)에서 받아 IndexedDB(kiwi-model)에 둔다.
 *   서비스 워커 캐시(cc-*)에는 넣지 않는다
 * - 분석은 Worker(morph.worker.ts)에서 한다. Kiwi는 메모리를 약 460MB 쓰고 줄이지 못해서, 한동안 쓰지 않으면 Worker를 닫아 돌려준다
 * - 결과 모양은 서버 /api/speech/morphs와 같다 ({ form, tag, sent })
 * - 어디서든 실패하면 null을 돌려주고, 부르는 쪽은 예전처럼 글자 맞추기로 센다
 * 이 파일은 Worker도 불러 쓴다. 맨 위에서 window나 화면을 건드리지 않는다.
 */

/** kiwi-nlp 판(package.json)과 모델 판. 바뀌면 받아 둔 모델을 다시 받는다 */
export const KIWI_VERSION = '0.24.0';
/**
 * 기기가 받는 모델 파일 (서버 local-speech.ts의 KIWI_DEVICE_FILES와 같다).
 * 사전(default.dict, multi.dict)과 nounchr.mdl은 뺀다. 말끝, 연결어미, 접속부사 결과가 같고 메모리를 300MB 가까이 덜 쓴다
 */
export const KIWI_FILES = ['cong.mdl', 'sj.morph', 'extract.mdl', 'combiningRule.txt', 'typo.dict', 'dialect.dict'] as const;
/** 위 파일로 Kiwi를 만들 때 쓰는 값. 빼 둔 사전은 읽지 않는다 */
export const KIWI_BUILD_ARGS = { modelType: 'cong', loadDefaultDict: false, loadMultiDict: false } as const;
/** 서버가 크기를 알려 주지 않을 때 화면에 보여 줄 크기 */
export const KIWI_APPROX_BYTES = 84_339_617;

// ───────── 결과 모양 ─────────

/** Kiwi 토큰 중 쓰는 칸 */
export interface KiwiTokenLike {
  str: string;
  tag: string;
  sentPosition: number;
}

/** Kiwi 토큰을 서버(/api/speech/morphs)와 같은 모양으로 바꾼다 */
export function toMorphs(tokens: readonly KiwiTokenLike[]): Morph[] {
  return tokens.map((t) => ({ form: t.str, tag: t.tag, sent: t.sentPosition }));
}

/**
 * 형태소를 어디서 받을지 고른다: 서버 결과가 있으면 서버 것, 없으면 기기 안 결과, 둘 다 없으면 null(규칙으로 센다).
 * 한쪽이 실패해도(던져도) 다음으로 넘어간다
 */
export async function pickMorphs(sources: { server: () => Promise<Morph[] | null>; device: () => Promise<Morph[] | null> }): Promise<Morph[] | null> {
  for (const get of [sources.server, sources.device]) {
    const got = await get().catch(() => null);
    if (got?.length) return got;
  }
  return null;
}

// ───────── 받을지 판단 ─────────

/** 설정에서 고른 값. auto는 고르지 않은 상태 */
export type MorphPref = 'auto' | 'on' | 'off';

export interface DeviceEnv {
  /** 휴대폰 앱(Capacitor) 안인지 */
  native: boolean;
  /** 손가락으로 쓰는 기기인지 (휴대폰, 태블릿 브라우저) */
  mobile: boolean;
  /** 데이터 절약 모드 (navigator.connection.saveData) */
  saveData?: boolean;
  /** navigator.connection.type (cellular, wifi 등. Chrome 안드로이드만 알려 준다) */
  connectionType?: string;
  /** navigator.connection.effectiveType (4g, 3g 등) */
  effectiveType?: string;
  /** navigator.deviceMemory (GB, Chrome만) */
  deviceMemory?: number;
}

/**
 * 묻지 않고 뒤에서 모델을 받아도 되는지.
 * 설정에서 켰으면 받고, 껐으면 받지 않는다. 고르지 않았으면 컴퓨터 브라우저에서 데이터 걱정이 없을 때만 받는다.
 * 휴대폰은 데이터와 메모리(약 460MB)를 생각해 설정에서 켰을 때만 받는다
 */
export function canAutoDownload(pref: MorphPref, env: DeviceEnv): boolean {
  if (pref !== 'auto') return pref === 'on';
  if (env.native || env.mobile || env.saveData) return false;
  if (env.connectionType === 'cellular' || /(^|-)(2g|3g)$/.test(env.effectiveType ?? '')) return false;
  return env.deviceMemory === undefined || env.deviceMemory >= 4;
}

/** 와이파이가 아닌 게 확실할 때만 true. 알 수 없으면(대부분의 브라우저) false */
export function onCellular(env: Pick<DeviceEnv, 'connectionType'>): boolean {
  return env.connectionType === 'cellular';
}

/**
 * 큰 모델을 받기 전에 물을 말. 데이터인 게 확실하면 데이터라고, 휴대폰인데 연결 종류를 알 수 없으면(아이폰 앱과 Safari는 알려 주지 않는다) 와이파이인지 확인하고,
 * 데스크톱처럼 물을 필요가 없으면 null
 */
export function downloadAsk(env: Pick<DeviceEnv, 'connectionType' | 'native' | 'mobile'>, mb: number): string | null {
  if (onCellular(env)) return `와이파이에 연결되어 있지 않아요. 데이터로 ${mb}MB를 받을까요?`;
  if (env.connectionType === 'wifi' || env.connectionType === 'ethernet') return null;
  if (env.native || env.mobile) return `${mb}MB를 받아요. 와이파이가 아니면 데이터를 써요. 지금 받을까요?`;
  return null;
}

// ───────── 저장 (IndexedDB) ─────────

const DB_NAME = 'kiwi-model';
const STORE = 'files';
const META = '__meta';

interface ModelMeta {
  version: string;
  bytes: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** 모델을 다 받아 두었는지 (판이 같을 때만) */
export async function modelReady(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  try {
    const meta = (await withStore('readonly', (s) => s.get(META))) as ModelMeta | undefined;
    return meta?.version === KIWI_VERSION;
  } catch {
    return false;
  }
}

/** 받아 둔 모델 파일을 읽는다. 다 있지 않으면 null (Worker가 쓴다) */
export async function readModelFiles(): Promise<Record<string, Uint8Array> | null> {
  if (!(await modelReady())) return null;
  const out: Record<string, Uint8Array> = {};
  for (const f of KIWI_FILES) {
    const buf = (await withStore('readonly', (s) => s.get(f))) as ArrayBuffer | undefined;
    if (!buf) return null;
    out[f] = new Uint8Array(buf);
  }
  return out;
}

// ───────── 받기 ─────────

export type ModelPhase = 'none' | 'downloading' | 'ready' | 'failed';
export interface ModelState {
  phase: ModelPhase;
  loaded: number;
  total: number;
}

let state: ModelState = { phase: 'none', loaded: 0, total: 0 };
const listeners = new Set<(s: ModelState) => void>();
const setState = (next: ModelState) => {
  state = next;
  listeners.forEach((fn) => fn(state));
};

/** 받는 중 진행률을 화면에 보여 줄 때 */
export function onModelState(fn: (s: ModelState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** 지금 상태. 받는 중이 아니면 IndexedDB를 보고 정한다 */
export async function modelState(): Promise<ModelState> {
  if (state.phase === 'downloading') return state;
  const ready = await modelReady();
  if (ready !== (state.phase === 'ready')) setState({ ...state, phase: ready ? 'ready' : state.phase === 'failed' ? 'failed' : 'none' });
  return state;
}

let downloading: Promise<boolean> | null = null;

/**
 * 모델 파일을 차례로 받아 IndexedDB에 둔다. 다 받은 뒤에 판 표시(__meta)를 써서, 중간에 끊기면 받지 않은 것으로 본다.
 * base는 서버 주소 앞부분 (휴대폰 앱은 VITE_API_BASE, 웹은 빈 문자열). 성공하면 true
 */
export function downloadModel(base: string, totalHint = 0): Promise<boolean> {
  downloading ??= (async () => {
    const total = totalHint || KIWI_APPROX_BYTES;
    let loaded = 0;
    setState({ phase: 'downloading', loaded, total });
    try {
      await withStore('readwrite', (s) => s.delete(META));
      for (const f of KIWI_FILES) {
        const res = await fetch(`${base}/api/models/kiwi/${f}`);
        if (!res.ok || !res.body) throw new Error(`모델 파일을 받지 못했어요 (${res.status})`);
        const parts: Uint8Array[] = [];
        let size = 0;
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value);
          size += value.length;
          loaded += value.length;
          setState({ phase: 'downloading', loaded, total: Math.max(total, loaded) });
        }
        const buf = new Uint8Array(size);
        let at = 0;
        for (const p of parts) {
          buf.set(p, at);
          at += p.length;
        }
        await withStore('readwrite', (s) => s.put(buf.buffer, f));
      }
      await withStore('readwrite', (s) => s.put({ version: KIWI_VERSION, bytes: loaded } satisfies ModelMeta, META));
      setState({ phase: 'ready', loaded, total: loaded });
      return true;
    } catch (err) {
      console.warn('기기 안 문장 분석 모델을 받지 못했어요', err);
      setState({ phase: 'failed', loaded, total });
      return false;
    } finally {
      downloading = null;
    }
  })();
  return downloading;
}

/** 받아 둔 모델을 지운다 (설정에서 끌 때) */
export async function clearModel(): Promise<void> {
  stopWorker();
  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  }
  setState({ phase: 'none', loaded: 0, total: 0 });
}

// ───────── 분석 (Worker) ─────────

/** 이만큼 쓰지 않으면 Worker를 닫아 메모리를 돌려준다 */
const IDLE_MS = 60_000;
/** 처음 한 번은 모델을 읽고 만드는 데 몇 초 걸린다. 이보다 오래 걸리면 규칙으로 센다 */
const ANALYZE_TIMEOUT_MS = 20_000;

type Reply = { id: number; morphs: Morph[] } | { id: number; error: string };

let worker: Worker | null = null;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;
const waiting = new Map<number, (m: Morph[] | null) => void>();

function stopWorker() {
  clearTimeout(idleTimer);
  worker?.terminate();
  worker = null;
  waiting.forEach((done) => done(null));
  waiting.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./morph.worker.ts', import.meta.url), { type: 'module', name: 'morph' });
  w.onmessage = (e: MessageEvent<Reply>) => {
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    if ('error' in e.data) console.warn('기기 안 문장 분석에 실패했어요', e.data.error);
    done?.('morphs' in e.data ? e.data.morphs : null);
  };
  // Worker가 죽으면(메모리 부족 등) 기다리던 요청은 규칙으로 센다
  w.onerror = () => stopWorker();
  worker = w;
  return w;
}

/** 받아 둔 모델로 이 기기에서 나눈다. 모델이 없거나 실패하면 null */
export async function analyzeOnDevice(text: string): Promise<Morph[] | null> {
  if (!text.trim() || typeof Worker === 'undefined' || !(await modelReady())) return null;
  clearTimeout(idleTimer);
  const id = ++seq;
  const result = await new Promise<Morph[] | null>((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve(null);
    }, ANALYZE_TIMEOUT_MS);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      resolve(m);
    });
    try {
      getWorker().postMessage({ id, text });
    } catch {
      waiting.delete(id);
      clearTimeout(timer);
      resolve(null);
    }
  });
  if (!waiting.size) idleTimer = setTimeout(stopWorker, IDLE_MS);
  return result;
}

// ───────── 설정 ─────────

const PREF_KEY = 'cc.deviceMorph';

/** 이 기기에서만 쓰는 값이라 동기화하는 기록 저장소가 아니라 localStorage에 둔다 */
export function readMorphPref(): MorphPref {
  try {
    const v = localStorage.getItem(PREF_KEY);
    return v === 'on' || v === 'off' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeMorphPref(pref: MorphPref) {
  try {
    if (pref === 'auto') localStorage.removeItem(PREF_KEY);
    else localStorage.setItem(PREF_KEY, pref);
  } catch {
    // 저장하지 못하면 이번 실행에서만 적용된다
  }
}

/** 지금 기기와 연결 상태 (브라우저가 알려 주는 만큼만) */
export function deviceEnv(native: boolean): DeviceEnv {
  const nav = globalThis.navigator as (Navigator & { connection?: { saveData?: boolean; type?: string; effectiveType?: string }; deviceMemory?: number }) | undefined;
  return {
    native,
    mobile: !!globalThis.matchMedia?.('(pointer: coarse)').matches,
    saveData: nav?.connection?.saveData,
    connectionType: nav?.connection?.type,
    effectiveType: nav?.connection?.effectiveType,
    deviceMemory: nav?.deviceMemory,
  };
}
