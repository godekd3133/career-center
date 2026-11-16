/**
 * 문서 파일(.docx, .hwpx, .hwp)에서 글자만 꺼낸다. 브라우저와 Node 모두에서 돌고, 파일은 기기 밖으로 보내지 않는다.
 * - docx, hwpx: zip 안의 XML. 문단(w:p, hp:p)마다 줄을 바꾼다
 * - hwp(한글 97 이후 5.x): OLE 복합 문서 안의 BodyText/Section* 스트림. 본문은 raw deflate로 압축돼 있다
 * 압축 풀기는 표준 DecompressionStream('deflate-raw')를 쓴다(라이브러리 없음).
 * 못 읽는 파일은 DocReadError의 kind로 까닭을 알려 주고, 화면에서 "열어서 복사해 넣어 주세요"로 안내한다.
 */

export type DocKind = 'docx' | 'hwpx' | 'hwp';

export class DocReadError extends Error {
  constructor(
    /** locked: 암호, distribution: 배포용 문서, broken: 손상되었거나 형식이 다름, empty: 글자가 없음 */
    public kind: 'locked' | 'distribution' | 'broken' | 'empty',
    message: string = kind,
  ) {
    super(message);
    this.name = 'DocReadError';
  }
}

/** 파일 이름으로 읽을 수 있는 문서 종류를 고른다 */
export function docKindOf(name: string): DocKind | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return ext === 'docx' || ext === 'hwpx' || ext === 'hwp' ? ext : null;
}

/** 압축을 풀었을 때 이보다 크면 멈춘다 (zip 폭탄 막기) */
const MAX_UNPACKED = 64 * 1024 * 1024;

async function inflateRaw(data: Uint8Array, limit = MAX_UNPACKED): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) throw new DocReadError('broken', 'too large');
      parts.push(value);
    }
  } catch (e) {
    // 한글 파일은 압축 끝 표시 없이 끝나는 경우가 있어, 그때까지 푼 내용은 살린다
    if (e instanceof DocReadError) throw e;
    if (!parts.length) throw new DocReadError('broken', 'inflate');
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ───────── zip ─────────

/** zip에서 pick이 고른 파일만 풀어 이름별로 돌려준다 */
export async function unzip(bytes: Uint8Array, pick: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new DocReadError('broken', 'not zip');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const names = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new DocReadError('broken', 'bad zip directory');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const packed = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!pick(name)) continue;
    if (flags & 1) throw new DocReadError('locked', 'zip encrypted');
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw new DocReadError('broken', 'bad zip entry');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + packed);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflateRaw(raw));
    else throw new DocReadError('broken', `zip method ${method}`);
  }
  return out;
}

// ───────── XML(docx, hwpx) ─────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e] ?? m;
  });

/** 줄 끝 공백을 지우고 빈 줄은 하나로 줄인다 */
export function tidyText(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 워드(w:)와 한글(hp:) 본문 XML에서 글자를 꺼낸다. 문단이 끝나면 줄을 바꾸고, 탭과 줄바꿈도 살린다.
 * 표 안의 문단도 차례대로 나온다.
 */
export function xmlParagraphs(xml: string): string {
  let out = '';
  let inText = false;
  const re = /<(\/?)([\w.-]+:)?([\w.-]+)((?:\s[^>]*?)?)(\/?)>|([^<]+)/g;
  for (let m: RegExpExecArray | null; (m = re.exec(xml)); ) {
    if (m[6] !== undefined) {
      if (inText) out += unescapeXml(m[6]);
      continue;
    }
    const [, close, , local, attrs, self] = m;
    if (local === 't') inText = !close && !self;
    else if (local === 'p' && close) out += '\n';
    else if (local === 'tab' && !close && !/\bw:val=/.test(attrs)) out += '\t';
    else if ((local === 'br' || local === 'cr' || local === 'lineBreak') && !close) out += '\n';
  }
  return tidyText(out);
}

/** docx 본문 */
export async function docxText(bytes: Uint8Array): Promise<string> {
  const files = await unzip(bytes, (n) => n === 'word/document.xml' || n === 'META-INF/manifest.xml');
  const doc = files.get('word/document.xml');
  if (!doc) {
    // 암호를 건 워드 파일은 zip이 아니라 OLE 복합 문서라 여기까지 오지 않는다(isOle로 먼저 가른다)
    throw new DocReadError('broken', 'no word/document.xml');
  }
  return xmlParagraphs(new TextDecoder().decode(doc));
}

/** hwpx 본문 (Contents/section0.xml, section1.xml ...) */
export async function hwpxText(bytes: Uint8Array): Promise<string> {
  const files = await unzip(bytes, (n) => /^Contents\/section\d+\.xml$/i.test(n) || n === 'META-INF/manifest.xml');
  const manifest = files.get('META-INF/manifest.xml');
  if (manifest && /encryption-data/i.test(new TextDecoder().decode(manifest))) throw new DocReadError('locked', 'hwpx encrypted');
  const sections = [...files.keys()].filter((n) => n !== 'META-INF/manifest.xml').sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  if (!sections.length) throw new DocReadError('broken', 'no sections');
  return tidyText(sections.map((n) => xmlParagraphs(new TextDecoder().decode(files.get(n)!))).join('\n\n'));
}

// ───────── OLE 복합 문서(hwp) ─────────

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
export const isOle = (bytes: Uint8Array) => bytes.length >= 512 && OLE_MAGIC.every((b, i) => bytes[i] === b);

const END_OF_CHAIN = 0xfffffffe;

/** OLE 복합 문서에서 스트림을 경로("BodyText/Section0")별로 읽는다 */
export function readOle(bytes: Uint8Array): Map<string, Uint8Array> {
  if (!isOle(bytes)) throw new DocReadError('broken', 'not ole');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const secSize = 1 << v.getUint16(30, true);
  const miniSize = 1 << v.getUint16(32, true);
  if (secSize !== 512 && secSize !== 4096) throw new DocReadError('broken', 'sector size');
  const fatCount = v.getUint32(44, true);
  const dirStart = v.getUint32(48, true);
  const cutoff = v.getUint32(56, true);
  const miniFatStart = v.getUint32(60, true);
  let difatSec = v.getUint32(68, true);
  const secOffset = (s: number) => (s + 1) * secSize;
  const u32 = (off: number) => (off + 4 <= bytes.length ? v.getUint32(off, true) : END_OF_CHAIN);

  // FAT 섹터 목록 (헤더의 109개 + DIFAT 이어짐)
  const fatSecs: number[] = [];
  for (let i = 0; i < 109 && fatSecs.length < fatCount; i++) fatSecs.push(u32(76 + i * 4));
  for (let guard = 0; difatSec < END_OF_CHAIN - 2 && fatSecs.length < fatCount && guard < 10000; guard++) {
    const base = secOffset(difatSec);
    const per = secSize / 4 - 1;
    for (let i = 0; i < per && fatSecs.length < fatCount; i++) fatSecs.push(u32(base + i * 4));
    difatSec = u32(base + per * 4);
  }
  const perSec = secSize / 4;
  const fat = (s: number) => {
    const fs = fatSecs[Math.floor(s / perSec)];
    return fs === undefined ? END_OF_CHAIN : u32(secOffset(fs) + (s % perSec) * 4);
  };
  const chain = (start: number, next: (s: number) => number) => {
    const list: number[] = [];
    const seen = new Set<number>();
    for (let s = start; s < END_OF_CHAIN - 2 && !seen.has(s); s = next(s)) {
      seen.add(s);
      list.push(s);
    }
    return list;
  };
  const readBig = (start: number, size: number) => {
    const out = new Uint8Array(size);
    let at = 0;
    for (const s of chain(start, fat)) {
      if (at >= size) break;
      const off = secOffset(s);
      const part = bytes.subarray(off, Math.min(off + secSize, off + size - at, bytes.length));
      out.set(part, at);
      at += part.length;
    }
    return out;
  };

  // 디렉터리
  const dirSecs = chain(dirStart, fat);
  const dir = new Uint8Array(dirSecs.length * secSize);
  dirSecs.forEach((s, i) => dir.set(bytes.subarray(secOffset(s), secOffset(s) + secSize), i * secSize));
  const dv = new DataView(dir.buffer);
  type Entry = { name: string; type: number; left: number; right: number; child: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nameLen = Math.min(dv.getUint16(off + 64, true), 64);
    let name = '';
    for (let i = 0; i + 2 < nameLen; i += 2) name += String.fromCharCode(dv.getUint16(off + i, true));
    entries.push({ name, type: dir[off + 66], left: dv.getUint32(off + 68, true), right: dv.getUint32(off + 72, true), child: dv.getUint32(off + 76, true), start: dv.getUint32(off + 116, true), size: dv.getUint32(off + 120, true) });
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw new DocReadError('broken', 'no root');

  // 작은 스트림은 루트가 들고 있는 미니 스트림 안에 있다
  const ministream = readBig(root.start, root.size);
  const miniFatSecs = chain(miniFatStart, fat);
  const miniFat = (s: number) => {
    const fs = miniFatSecs[Math.floor(s / perSec)];
    return fs === undefined ? END_OF_CHAIN : u32(secOffset(fs) + (s % perSec) * 4);
  };
  const readMini = (start: number, size: number) => {
    const out = new Uint8Array(size);
    let at = 0;
    for (const s of chain(start, miniFat)) {
      if (at >= size) break;
      const part = ministream.subarray(s * miniSize, Math.min(s * miniSize + miniSize, s * miniSize + size - at));
      out.set(part, at);
      at += part.length;
    }
    return out;
  };

  const out = new Map<string, Uint8Array>();
  const seen = new Set<number>();
  const walk = (id: number, prefix: string) => {
    if (id >= entries.length || seen.has(id)) return;
    seen.add(id);
    const e = entries[id];
    walk(e.left, prefix);
    walk(e.right, prefix);
    const path = prefix + e.name;
    if (e.type === 2) out.set(path, e.size < cutoff ? readMini(e.start, e.size) : readBig(e.start, e.size));
    else if (e.type === 1) walk(e.child, `${path}/`);
  };
  walk(root.child, '');
  return out;
}

/** 한글 본문 레코드에서 문단 글자(HWPTAG_PARA_TEXT)만 꺼낸다 */
export function hwpRecordsText(data: Uint8Array): string {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let out = '';
  for (let p = 0; p + 4 <= data.length; ) {
    const head = v.getUint32(p, true);
    p += 4;
    const tag = head & 0x3ff;
    let size = head >>> 20;
    if (size === 0xfff) {
      if (p + 4 > data.length) break;
      size = v.getUint32(p, true);
      p += 4;
    }
    if (tag === 67) {
      const end = Math.min(p + size, data.length);
      for (let i = p; i + 2 <= end; ) {
        const c = v.getUint16(i, true);
        i += 2;
        if (c >= 32) out += String.fromCharCode(c);
        else if (c === 9) {
          out += '\t';
          i += 14;
        } else if (c === 10) out += '\n';
        else if (c === 13) out += '\n';
        else if (c === 24 || c === 30 || c === 31) out += c === 24 ? '-' : ' ';
        else if (c === 0 || (c >= 25 && c <= 29)) continue;
        // 나머지 제어 문자(표, 그림, 각주, 필드 등)는 8글자 크기라 뒤 7글자를 건너뛴다
        else i += 14;
      }
    }
    p += size;
  }
  return out;
}

/** hwp 5.x 본문 */
export async function hwpText(bytes: Uint8Array): Promise<string> {
  const streams = readOle(bytes);
  const header = streams.get('FileHeader');
  if (!header || header.length < 40 || !new TextDecoder().decode(header.subarray(0, 17)).startsWith('HWP Document File')) throw new DocReadError('broken', 'not hwp');
  const props = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(36, true);
  if (props & 2) throw new DocReadError('locked', 'hwp password');
  if (props & 4) throw new DocReadError('distribution', 'hwp distribution');
  const compressed = (props & 1) !== 0;
  const sections = [...streams.keys()]
    .filter((n) => /^BodyText\/Section\d+$/.test(n))
    .sort((a, b) => Number(a.match(/\d+$/)?.[0]) - Number(b.match(/\d+$/)?.[0]));
  if (!sections.length) throw new DocReadError(streams.has('ViewText/Section0') ? 'distribution' : 'broken', 'no body');
  const parts: string[] = [];
  for (const n of sections) {
    const raw = streams.get(n)!;
    parts.push(hwpRecordsText(compressed ? await inflateRaw(raw) : raw));
  }
  return tidyText(parts.join('\n\n'));
}

/** 문서 종류에 맞춰 글자를 꺼낸다. 글자가 하나도 없으면 empty 오류 */
export async function docText(kind: DocKind, bytes: Uint8Array): Promise<string> {
  // 암호를 건 docx와 hwpx는 zip이 아니라 OLE로 감싸져 있다. 확장자가 hwp가 아닌데 OLE면 암호 파일로 본다
  if (kind !== 'hwp' && isOle(bytes)) {
    const names = [...readOle(bytes).keys()];
    throw new DocReadError(names.includes('EncryptedPackage') || names.includes('EncryptionInfo') ? 'locked' : 'broken', 'ole wrapped');
  }
  const text = kind === 'docx' ? await docxText(bytes) : kind === 'hwpx' ? await hwpxText(bytes) : await hwpText(bytes);
  if (!text.trim()) throw new DocReadError('empty');
  return text;
}

// ───────── 여러 파일 묶기 ─────────

/** 파일 이름을 글 앞에 붙일 한 줄로. AI가 회사별로 나눌 때 힌트로 쓴다 */
export function fileHeading(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  return `[파일: ${base.replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ').trim()}]`;
}

/**
 * 긴 글을 max 글자 이하 조각으로 나눈다. 파일 머리줄([파일: ...]) 앞에서 먼저 자르고,
 * 한 파일이 너무 길면 빈 줄, 줄바꿈, 마지막에는 글자 수로 자른다.
 */
export function splitForImport(text: string, max: number): string[] {
  const t = text.trim();
  if (t.length <= max) return t ? [t] : [];
  const blocks = t.split(/\n+(?=\[파일: [^\]\n]*\]\n)/);
  const pieces: string[] = [];
  const cut = (s: string) => {
    let rest = s.trim();
    while (rest.length > max) {
      const window = rest.slice(0, max);
      let at = window.lastIndexOf('\n\n');
      if (at < max * 0.5) at = window.lastIndexOf('\n');
      if (at < max * 0.5) at = max;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) pieces.push(rest);
  };
  for (const b of blocks) cut(b);
  // 작은 조각은 max를 넘지 않게 다시 붙인다
  const out: string[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 2 + p.length <= max) out[out.length - 1] = `${last}\n\n${p}`;
    else out.push(p);
  }
  return out;
}
