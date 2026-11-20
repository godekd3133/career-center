/**
 * 내 화면으로 포트폴리오 면접의 화면 그림. 질문을 만들 때 보낼 크기와, 면접 중에 보여 줄 작은 그림을 만든다.
 * 작은 그림은 이 기기에만 두고 동기화하지 않는다 (면접 기록에는 화면 설명 글만 남는다). 최근 면접 6개까지만 둔다
 */

const KEY = (sessionId: string) => `cc.screens.${sessionId}`;
const INDEX = 'cc.screens.index';
const KEEP = 6;

/** 그림을 JPEG data URL로 줄인다. AI가 읽을 크기는 너비 1400px, 면접 중에 보여 줄 크기는 너비 720px */
export async function shrinkShot(file: File | Blob, maxW: number, quality = 0.85): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxW / bmp.width, (maxW * 4) / bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL('image/jpeg', quality);
}

export function saveShots(sessionId: string, thumbs: string[]) {
  try {
    const index = (JSON.parse(localStorage.getItem(INDEX) ?? '[]') as string[]).filter((id) => id !== sessionId);
    index.unshift(sessionId);
    for (const old of index.splice(KEEP)) localStorage.removeItem(KEY(old));
    localStorage.setItem(KEY(sessionId), JSON.stringify(thumbs));
    localStorage.setItem(INDEX, JSON.stringify(index));
  } catch {
    /* 공간이 없으면 면접 중에 그림만 못 보여 준다. 질문 아래 "몇 번 화면의 무엇"은 그대로 보인다 */
  }
}

export function readShots(sessionId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(sessionId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
