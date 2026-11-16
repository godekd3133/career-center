/**
 * 공고 원문에 들어 있는 그림 고르기.
 * 채용 사이트 본문에는 공고 내용 그림(모집 요강을 통째로 담은 큰 그림, 회사 배너) 말고도
 * 아이콘, 작은 캐릭터, 체크 표시, 워터마크 같은 장식 그림이 섞여 있다.
 * 장식 그림을 화면 너비로 늘리면 픽셀이 보이게 뭉개지므로, 크기와 파일 이름으로 걸러 낸다.
 */

export interface ImageSize {
  width: number;
  height: number;
}

// 파일 이름에 이런 말이 들어간 그림은 공고 내용이 아니다
const DECOR_NAME = /(watermark|logo|icon|(^|[_\-/])ico[_\-.]|btn|button|bullet|badge|emoticon|emoji|sticker|spacer|blank|pixel|sprite|divider|(^|[_\-/])(bar|dot|line|deco|arrow)[_\-.\d])/i;

/** 파일 이름만 보고 장식 그림인지 */
export function isDecorName(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  const file = path.slice(path.lastIndexOf('/') + 1);
  return DECOR_NAME.test(file);
}

/**
 * 크기를 보고 장식 그림인지.
 * - 가로 200px 미만이거나 세로 80px 미만 (아이콘, 작은 캐릭터, 구분선)
 * - 긴 변도 300px 미만 (작은 정사각형 일러스트)
 * - 가로가 세로의 10배를 넘는 띠 (구분선)
 */
export function isDecorSize({ width, height }: ImageSize): boolean {
  if (!width || !height) return false;
  if (width < 200 || height < 80) return true;
  if (Math.max(width, height) < 300) return true;
  return width / height > 10;
}

/** 장식 그림인지. 크기를 모르면 파일 이름만 본다 */
export function isDecorImage(url: string, size?: ImageSize | null): boolean {
  if (isDecorName(url)) return true;
  return size ? isDecorSize(size) : false;
}

/** 공고 그림 목록에서 장식 그림을 빼고, 같은 그림은 한 번만 남긴다 (크기를 모르는 그림은 남긴다) */
export function pickPostingImages(urls: string[], sizes: Record<string, ImageSize | null | undefined> = {}, limit = 12): string[] {
  const out: string[] = [];
  for (const u of urls) {
    if (out.includes(u) || isDecorImage(u, sizes[u])) continue;
    out.push(u);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 그림 파일 앞부분에서 가로, 세로 크기를 읽는다 (PNG, GIF, JPEG, WebP).
 * 전체를 받지 않고 앞 몇십 KB만 받아도 된다. 모르는 형식이면 null.
 */
export function imageSizeOf(b: Uint8Array): ImageSize | null {
  const u16be = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u24le = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const u32be = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return { width: u32be(16), height: u32be(20) };
  if (b.length >= 10 && ascii(0, 3) === 'GIF') return { width: u16le(6), height: u16le(8) };
  if (b.length >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const kind = ascii(12, 4);
    if (kind === 'VP8X') return { width: u24le(24) + 1, height: u24le(27) + 1 };
    if (kind === 'VP8L') {
      const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      // SOF0~SOF15 (DHT 0xC4, JPG 0xC8, DAC 0xCC 빼고)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: u16be(i + 7), height: u16be(i + 5) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      i += 2 + u16be(i + 2);
    }
  }
  return null;
}
