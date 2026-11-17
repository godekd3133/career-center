/**
 * 공고 원문 그림에서 장식 그림(아이콘, 작은 캐릭터, 워터마크)을 뺀다.
 * 그림 파일의 앞부분만 받아 가로, 세로 크기를 읽고, 크기와 파일 이름으로 고른다.
 * 크기를 못 읽은 그림은 남긴다 (화면이 그림을 받은 뒤 한 번 더 거른다).
 */
import { imageSizeOf, pickPostingImages, type ImageSize } from '@cc/core';

const sizeCache = new Map<string, { size: ImageSize | null; at: number }>();
const DAY = 24 * 3600_000;

/** 공고 본문에 적힌 그림 주소만 읽는다: https, 사설 주소와 IP 주소는 받지 않는다 */
function probeable(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname;
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return false;
    if (/^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false;
    return true;
  } catch {
    return false;
  }
}

async function readHead(url: string): Promise<Uint8Array | null> {
  const res = await fetch(url, { headers: { Range: 'bytes=0-65535', 'User-Agent': 'CareerCenterBot/0.1' }, redirect: 'manual', signal: AbortSignal.timeout(5000) });
  if (!res.ok || !res.body) return null;
  if (!/^image\//.test(res.headers.get('content-type') ?? '')) return null;
  // Range를 무시하고 통째로 보내는 곳도 있어서, 64KB까지만 읽고 끊는다
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  while (got < 65536) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
  }
  void reader.cancel().catch(() => undefined);
  const out = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function imageSize(url: string): Promise<ImageSize | null> {
  const hit = sizeCache.get(url);
  if (hit && Date.now() - hit.at < DAY) return hit.size;
  let size: ImageSize | null = null;
  if (probeable(url)) {
    try {
      const head = await readHead(url);
      size = head ? imageSizeOf(head) : null;
    } catch {
      size = null;
    }
  }
  if (sizeCache.size > 5000) sizeCache.clear();
  sizeCache.set(url, { size, at: Date.now() });
  return size;
}

/** 공고 그림 목록에서 공고 내용 그림만 남긴다 (같은 그림은 한 번, 많아야 12장) */
export async function keepContentImages(urls: string[]): Promise<string[]> {
  const unique = [...new Set(urls)].slice(0, 24);
  const sizes = Object.fromEntries(await Promise.all(unique.map(async (u) => [u, await imageSize(u)] as const)));
  return pickPostingImages(unique, sizes);
}
