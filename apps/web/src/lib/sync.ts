import { exportBundle, mergeBundle } from './store.ts';

/**
 * 기기 간 동기화. 계정 없이 "동기화 코드" 하나로 기기를 잇는다.
 * - 코드에서 암호화 키(AES-GCM)와 보관함 id를 만든다. 코드는 이 기기에만 저장하고 서버로 보내지 않는다.
 * - 서버에는 암호문만 올라간다. 코드를 잃어버리면 서버에 있는 내용도 다시 열 수 없다.
 */

const KEY = 'cc.sync.v1';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface SyncState {
  code: string;
  lastSyncedAt?: string;
}

export function syncState(): SyncState | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

function saveState(s: SyncState | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new CustomEvent('cc-sync'));
}

export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

export function normalizeCode(input: string): string {
  const c = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.match(/.{1,4}/g)?.join('-') ?? '';
}

const enc = new TextEncoder();
const toB64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function vaultId(code: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(`career-center:vault:${code}`));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function deriveKey(code: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('career-center:sync:v1'), iterations: 210_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function pull(code: string): Promise<number> {
  const res = await fetch(`/api/sync/${await vaultId(code)}`);
  if (res.status === 404) return 0;
  if (!res.ok) throw new Error('동기화 서버에 연결하지 못했어요.');
  const body = (await res.json()) as { iv: string; data: string };
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(body.iv) }, await deriveKey(code), fromB64(body.data));
  } catch {
    throw new Error('코드가 맞지 않아요. 다른 기기에 표시된 코드를 다시 확인해 주세요.');
  }
  return mergeBundle(JSON.parse(new TextDecoder().decode(plain)));
}

async function push(code: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(code), enc.encode(JSON.stringify(exportBundle())));
  const res = await fetch(`/api/sync/${await vaultId(code)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ iv: toB64(iv), data: toB64(data), updatedAt: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error('동기화하지 못했어요. 잠시 후 다시 해 주세요.');
}

let running: Promise<number> | null = null;
/** 받아서 합치고 다시 올린다. 바뀐 항목 수를 돌려준다 */
export function syncNow(): Promise<number> {
  const s = syncState();
  if (!s) return Promise.resolve(0);
  running ??= (async () => {
    try {
      const changed = await pull(s.code);
      await push(s.code);
      saveState({ ...s, lastSyncedAt: new Date().toISOString() });
      return changed;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** 이 기기에서 새로 시작: 코드를 만들고 지금 내용을 올린다 */
export async function startSync(): Promise<string> {
  const code = newCode();
  saveState({ code });
  await syncNow();
  return code;
}

/** 다른 기기의 코드로 잇기 */
export async function joinSync(input: string): Promise<number> {
  const code = normalizeCode(input);
  if (code.replace(/-/g, '').length !== 20) throw new Error('코드는 20글자예요. 다시 확인해 주세요.');
  const res = await fetch(`/api/sync/${await vaultId(code)}`);
  if (res.status === 404) throw new Error('이 코드로 동기화한 기기가 없어요. 다른 기기에서 먼저 동기화를 켜 주세요.');
  saveState({ code });
  return syncNow();
}

export function stopSync() {
  saveState(null);
}

/** 앱이 켜져 있는 동안: 바뀌면 3초 뒤 올리고, 다시 볼 때마다 받아 온다 */
export function autoSync() {
  let timer = 0;
  window.addEventListener('cc-changed', () => {
    if (!syncState()) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void syncNow().catch(() => undefined), 3000);
  });
  const pullSoon = () => {
    if (syncState() && document.visibilityState === 'visible') void syncNow().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', pullSoon);
  window.setInterval(pullSoon, 60_000);
  pullSoon();
}
