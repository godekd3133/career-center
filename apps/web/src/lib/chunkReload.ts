/**
 * 화면 코드 파일을 받지 못했을 때(새 버전이 올라가 예전 파일이 없어졌거나, 연결이 잠깐 끊겼을 때).
 * 한 번 실패한 import는 다시 불러도 계속 실패라서, 페이지를 한 번만 새로 불러온다.
 * 새로 불러온 뒤에도 실패하면 RouteBoundary가 "다시 불러오기"를 보여 준다.
 */
import { kv } from './kv.ts';

const KEY = 'cc-chunk-reload';

/** 뒤에서 IndexedDB에 저장하고 있던 값을 마저 쓰고 새로 불러온다 (방금 쓴 글이 사라지지 않게) */
export function reloadAfterSave() {
  void kv.flush().finally(() => location.reload());
}

export function isChunkLoadError(e: unknown): boolean {
  const name = e instanceof Error ? e.name : '';
  const msg = e instanceof Error ? e.message : String(e);
  return name === 'ChunkLoadError' || /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|Unable to preload CSS/i.test(msg);
}

/** 이번 탭에서 아직 새로 불러온 적이 없으면 새로 불러오고 true. 이미 했으면 false */
export function reloadOnceForChunk(): boolean {
  try {
    if (sessionStorage.getItem(KEY)) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  reloadAfterSave();
  return true;
}

/** 화면 코드를 잘 받았으면 표시를 지운다. 새로 불러온 직후(10초 안)는 남겨 두어 되풀이되지 않게 한다 */
export function clearChunkReload() {
  try {
    const at = Number(sessionStorage.getItem(KEY));
    if (at && Date.now() - at > 10_000) sessionStorage.removeItem(KEY);
  } catch {
    /* 저장소를 못 쓰는 창 */
  }
}

/** 사용자가 직접 다시 불러올 때 */
export function reloadNow() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* 저장소를 못 쓰는 창 */
  }
  reloadAfterSave();
}
