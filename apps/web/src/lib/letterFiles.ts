import { docKindOf, DocReadError, docText } from '@cc/core';
import { extractText } from './pdf.ts';

/**
 * 예전 자소서 파일 읽기 (#/me/import). PDF, 워드(.docx), 한글(.hwpx, .hwp), 글 파일을 이 기기 안에서만 읽는다.
 * 글자 꺼내기는 @cc/core의 docText.ts(테스트 있음)가 하고, 여기서는 파일 고르기와 안내 문구만 맡는다.
 */

export const LETTER_ACCEPT = '.pdf,.docx,.hwpx,.hwp,.txt,.md';
/** 한 번에 읽는 파일 수 */
export const MAX_LETTER_FILES = 40;
const MAX_MB = 20;

const extOf = (name: string) => name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
const READABLE = new Set(['pdf', 'docx', 'hwpx', 'hwp', 'txt', 'md']);
/** 폴더 안에서 고를 파일. 숨김 파일과 한글, 워드가 열려 있을 때 생기는 임시 파일(~$)은 뺀다 */
export const isLetterFile = (name: string) => READABLE.has(extOf(name)) && !/^(\.|~\$)/.test(name.split('/').pop() ?? name);

export type FileRead = { name: string; text: string; note?: string } | { name: string; fail: string };

const COPY = '열어서 글을 복사해 넣어 주세요.';

function failText(name: string, e: unknown): string {
  const ext = extOf(name);
  if (e instanceof DocReadError) {
    if (e.kind === 'locked') return `암호가 걸려 있어서 열지 못했어요. ${COPY}`;
    if (e.kind === 'distribution') return `배포용 문서라 글을 꺼낼 수 없어요. ${COPY}`;
    if (e.kind === 'empty') return ext === 'pdf' ? `글자가 없는 파일이에요. 사진으로 된 PDF라면 ${COPY}` : `글자가 없는 파일이에요.`;
    return `이 파일은 글을 꺼내지 못했어요. ${COPY}`;
  }
  return e instanceof Error && e.message ? e.message : `이 파일은 글을 꺼내지 못했어요. ${COPY}`;
}

/** 파일 하나를 읽는다. 실패해도 던지지 않고 까닭을 돌려준다 */
export async function readLetterFile(file: File): Promise<FileRead> {
  const name = file.name;
  const ext = extOf(name);
  try {
    if (ext === 'doc') return { name, fail: `예전 워드 파일(.doc)은 ${COPY}` };
    if (!READABLE.has(ext)) return { name, fail: `읽을 수 없는 파일 종류예요. ${COPY}` };
    if (file.size > MAX_MB * 1024 * 1024) return { name, fail: `${MAX_MB}MB보다 큰 파일이에요. ${COPY}` };
    const kind = docKindOf(name);
    if (kind) return { name, text: await docText(kind, new Uint8Array(await file.arrayBuffer())) };
    const r = await extractText(file);
    if (!r.text) throw new DocReadError('empty');
    return { name, text: r.text, note: r.note };
  } catch (e) {
    return { name, fail: failText(name, e) };
  }
}

// ───────── 끌어다 놓기 (폴더 포함) ─────────

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (ok: (f: File) => void, fail: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (list: Entry[]) => void, fail: (e: unknown) => void) => void };
};

async function walk(entry: Entry, out: File[], depth = 0): Promise<void> {
  if (out.length >= MAX_LETTER_FILES * 3 || depth > 6) return;
  if (entry.isFile && entry.file) {
    if (!isLetterFile(entry.name) && !/\.doc$/i.test(entry.name)) return;
    const f = await new Promise<File | null>((ok) => entry.file!(ok, () => ok(null)));
    if (f) out.push(f);
    return;
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    // readEntries는 한 번에 100개쯤만 주므로 빈 목록이 올 때까지 다시 부른다
    for (;;) {
      const list = await new Promise<Entry[]>((ok) => reader.readEntries(ok, () => ok([])));
      if (!list.length) break;
      for (const e of list) await walk(e, out, depth + 1);
    }
  }
}

/** 끌어다 놓은 것에서 파일을 꺼낸다. 폴더면 안까지 들어가고, 폴더를 못 여는 브라우저면 파일만 */
export async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items ?? []).filter((i) => i.kind === 'file');
  const entries = items.map((i) => (i as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.() ?? null);
  if (entries.length && entries.every(Boolean)) {
    const out: File[] = [];
    for (const e of entries as Entry[]) await walk(e, out);
    return out;
  }
  return Array.from(dt.files ?? []);
}

/** 폴더 고르기(input webkitdirectory)를 쓸 수 있는 브라우저인지 */
export const canPickFolder = () => typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input');

/** 폰이나 태블릿처럼 손가락으로 쓰는 기기인지 (파일이 노트북에 있을 가능성이 크다) */
export const isTouchDevice = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
