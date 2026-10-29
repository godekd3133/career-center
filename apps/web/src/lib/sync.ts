import { base64ToBytes, bytesToBase64, type Bundle, type MergeOptions } from '@cc/core';
import { clearLocalData, exportBundle, mergeBundle } from './store.ts';
import { disableNotifications, notifyEnabled } from './notify.ts';
import { toast } from './celebrate.ts';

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
  /** 연속으로 실패한 횟수와 마지막 오류. 성공하면 지운다 */
  failures?: number;
  lastError?: string;
}

/** 이만큼 연속으로 실패하면 설정에 "동기화가 멈췄어요"를 보여 준다 */
export const STALL_AFTER = 3;

/** 모두 삭제하면 금고를 이 표시 하나로 바꾼다. 같은 코드를 쓰는 다른 기기는 받자마자 스스로 지운다 */
const WIPED = '__wipedAt';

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
const toB64 = (buf: ArrayBuffer | Uint8Array) => bytesToBase64(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
const fromB64 = (s: string) => base64ToBytes(s) as Uint8Array<ArrayBuffer>;

async function vaultId(code: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(`career-center:vault:${code}`));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function deriveKey(code: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: enc.encode('career-center:sync:v1'), iterations: 210_000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

class WipedError extends Error {}

/** stillCurrent: 받는 동안 동기화를 끄거나 모두 지웠으면 합치지 않는다 */
/** 받은 금고 내용 그대로 (합친 뒤 이 기기 묶음과 같으면 다시 올리지 않으려고) */
let lastPulled: string | null = null;

async function pull(code: string, opts: MergeOptions = {}, stillCurrent: () => boolean = () => true): Promise<number> {
  lastPulled = null;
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
  const text = new TextDecoder().decode(plain);
  const bundle = JSON.parse(text) as Bundle & { [WIPED]?: string };
  if (bundle[WIPED]) throw new WipedError('이 코드의 기록은 모두 지워졌어요.');
  if (!stillCurrent()) return 0;
  const changed = mergeBundle(bundle, opts);
  lastPulled = text;
  return changed;
}

async function upload(code: string, text: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(code), enc.encode(text));
  const res = await fetch(`/api/sync/${await vaultId(code)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ iv: toB64(iv), data: toB64(data), updatedAt: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(res.status === 413 ? '기록이 너무 커서 올리지 못했어요.' : '동기화하지 못했어요. 잠시 후 다시 해 주세요.');
}

/** 지금 상태가 같은 코드일 때만 고친다 (도중에 끄거나 지웠으면 되살리지 않는다) */
function patchState(code: string, patch: Partial<SyncState>) {
  const cur = syncState();
  if (cur?.code === code) saveState({ ...cur, ...patch });
}

/** 다른 기기에서 모두 지웠다: 이 기기도 지우고 처음 화면으로 */
function wipedElsewhere() {
  saveState(null);
  clearLocalData();
  toast('다른 기기에서 기록을 모두 지웠어요', '이 기기의 기록도 함께 지웠어요');
  window.setTimeout(() => {
    location.hash = '#/';
    location.reload();
  }, 1500);
}

let running: Promise<number> | null = null;
/** 받아서 합치고 다시 올린다. 바뀐 항목 수를 돌려준다 */
export function syncNow(opts: MergeOptions = {}): Promise<number> {
  const s = syncState();
  if (!s) return Promise.resolve(0);
  running ??= (async () => {
    try {
      const changed = await pull(s.code, opts, () => syncState()?.code === s.code);
      if (syncState()?.code !== s.code) return changed;
      // 합친 결과가 금고와 똑같으면 올리지 않는다 (앱을 열 때마다 같은 내용을 다시 올리지 않게)
      const local = JSON.stringify(exportBundle());
      if (local !== lastPulled) await upload(s.code, local);
      patchState(s.code, { lastSyncedAt: new Date().toISOString(), failures: 0, lastError: undefined });
      return changed;
    } catch (e) {
      if (e instanceof WipedError) {
        if (syncState()?.code === s.code) wipedElsewhere();
        throw e;
      }
      patchState(s.code, { failures: (syncState()?.failures ?? 0) + 1, lastError: (e as Error).message });
      throw e;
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

/**
 * 다른 기기의 코드로 잇기. 금고를 먼저 받아 금고 쪽을 따른다.
 * (이 기기는 시작 흐름에서 설정과 꾸미기를 방금 저장했어서, 시각만 보면 원래 기기 것을 덮어쓴다)
 */
export async function joinSync(input: string): Promise<number> {
  const code = normalizeCode(input);
  if (code.replace(/-/g, '').length !== 20) throw new Error('코드는 20글자예요. 다시 확인해 주세요.');
  const res = await fetch(`/api/sync/${await vaultId(code)}`);
  if (res.status === 404) throw new Error('이 코드로 동기화한 기기가 없어요. 다른 기기에서 먼저 동기화를 켜 주세요.');
  if (!res.ok) throw new Error('동기화 서버에 연결하지 못했어요.');
  // 지운 금고에 이으면 이 기기까지 지워지니, 잇기 전에 먼저 확인한다
  const changed = await pull(code, { preferRemote: true }).catch((e) => {
    if (e instanceof WipedError) throw new Error('이 코드의 기록은 모두 지워졌어요. 새 코드로 동기화를 켜 주세요.');
    throw e;
  });
  saveState({ code });
  await syncNow();
  return changed;
}

export function stopSync() {
  saveState(null);
}

/**
 * 모두 삭제: 동기화를 끄고, 금고를 "지웠음" 표시로 바꾸고, 앱 밖 알림을 끄고, 이 기기의 cc. 키를 모두 지운다.
 * 금고를 못 바꿨으면 vaultCleared가 false다 (이 기기는 그래도 지운다).
 */
export async function deleteEverything(): Promise<{ vaultCleared: boolean }> {
  const s = syncState();
  saveState(null);
  await running?.catch(() => undefined);
  let vaultCleared = true;
  if (s) {
    try {
      await upload(s.code, JSON.stringify({ [WIPED]: new Date().toISOString() }));
    } catch {
      vaultCleared = false;
    }
  }
  if (notifyEnabled()) await disableNotifications().catch(() => undefined);
  clearLocalData();
  return { vaultCleared };
}

/** 앱이 켜져 있는 동안: 바뀌면 3초 뒤 올리고, 다시 볼 때마다 받아 온다. 실패는 syncNow가 상태에 적어 설정에서 보여 준다 */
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
