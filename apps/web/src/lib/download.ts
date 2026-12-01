/**
 * 만든 파일(.docx, .ics, .md, PDF)을 사용자에게 넘긴다. 내려받기와 공유는 모두 여기를 거친다.
 *
 * 1. 휴대폰 앱(Capacitor): Filesystem 플러그인으로 캐시 폴더에 쓰고 Share 플러그인으로 공유 창을 연다.
 *    Android 웹뷰에는 navigator.share가 없고 <a download>도 동작하지 않아서 이 길이 꼭 있어야 한다.
 * 2. 휴대폰 웹(터치 화면)이나 share: 'always': 파일 공유가 되면 공유 창(캘린더, 파일, 메일로 보내기)을 연다.
 * 3. 그 밖에는 <a download>로 내려받는다.
 */
import { toast } from './celebrate.ts';

export type SaveResult = 'shared' | 'downloaded' | 'ready' | 'cancelled' | 'failed';

export type SaveOptions = {
  /** 공유 창 제목. 없으면 파일 이름 */
  title?: string;
  /** 'touch'(기본): 터치 화면일 때만 공유 창. 'always': 파일 공유가 되면 늘 공유 창 */
  share?: 'touch' | 'always';
  /** false면 공유가 안 될 때 내려받지 않고 'failed'를 돌려준다 */
  download?: boolean;
};

// 웹은 @capacitor/core를 쓰지 않아서, 앱이 넣어 주는 브리지(window.Capacitor)로 Filesystem, Share 플러그인을 부른다
type CapacitorBridge = {
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
};
const capacitor = () => (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor;
export const isNativeApp = () => !!capacitor()?.isNativePlatform?.();
const nativeBridge = () => {
  const c = capacitor();
  return c?.isNativePlatform?.() && c.nativePromise && c.isPluginAvailable?.('Share') && c.isPluginAvailable('Filesystem') ? c : null;
};

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 앱에서 파일을 캐시 폴더에 쓰고 기기 공유 창을 연다. 플러그인이 없으면 null */
async function shareNative(file: File, title: string): Promise<SaveResult | null> {
  const cap = nativeBridge();
  if (!cap) return null;
  try {
    const { uri } = (await cap.nativePromise!('Filesystem', 'writeFile', { path: file.name, data: await blobBase64(file), directory: 'CACHE', recursive: true })) as { uri: string };
    await cap.nativePromise!('Share', 'share', { title, dialogTitle: title, files: [uri] });
    return 'shared';
  } catch (e) {
    // 공유 창을 그냥 닫으면 "Share canceled"로 끝난다
    return /cancel/i.test(e instanceof Error ? e.message : String(e)) ? 'cancelled' : 'failed';
  }
}

const canShareFile = (file: File) => typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });

async function shareWeb(file: File, title: string): Promise<SaveResult> {
  try {
    await navigator.share({ files: [file], title });
    return 'shared';
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') {
      // 파일을 만드는 사이 누른 효과가 끝났다. 토스트 버튼으로 한 번 더 누르게 한다
      toast('파일을 만들었어요', '보내기를 누르면 공유 창이 열려요', { ms: 12000, action: { label: '보내기', run: () => void navigator.share({ files: [file], title }).catch(() => undefined) } });
      return 'ready';
    }
    return 'failed';
  }
}

function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function saveFile(blob: Blob, name: string, opts: SaveOptions = {}): Promise<SaveResult> {
  const file = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: blob.type });
  const title = opts.title ?? name;
  const native = await shareNative(file, title);
  if (native && native !== 'failed') return native;
  const touch = isNativeApp() || opts.share === 'always' || !!globalThis.matchMedia?.('(pointer: coarse)').matches;
  if (touch && canShareFile(file)) {
    const r = await shareWeb(file, title);
    if (r !== 'failed') return r;
    // 공유가 막히면 내려받기로 넘어간다
  }
  if (opts.download === false) return 'failed';
  downloadFile(file);
  return 'downloaded';
}
