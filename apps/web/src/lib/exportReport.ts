/**
 * 리포트 내보내기. ReportSheet(components/report-sheet)가 부르지만 아무 요소에나 쓸 수 있다.
 *
 * - saveReportPdf(el, opts)  "PDF로 저장"
 *     웹과 데스크톱 앱: 리포트만 남긴 인쇄 화면(window.print)을 연다. 인쇄 창에서 "PDF로 저장"을 고르면 된다.
 *     휴대폰 앱(Capacitor): 웹뷰 인쇄가 잘 안 돼서 PDF 파일을 직접 만들어 공유 시트로 넘긴다("파일에 저장"을 고를 수 있다).
 *     Android 웹뷰에는 navigator.share가 없어서, 앱에서는 Filesystem 플러그인으로 캐시 폴더에 쓰고 Share 플러그인으로 연다.
 * - shareReport(el, opts)    "공유"
 *     PDF 파일을 공유 시트로 보낸다. 파일 공유가 안 되면 글로 보내고, 그것도 안 되면 클립보드에 복사한다.
 * - makeReportPdf(el, opts)  PDF Blob만 만든다. 화면을 그림으로 떠서(html2canvas-pro) A4 쪽에 나눠 담는다.
 *     섹션과 카드 경계에서 쪽을 나누고, [data-rs-break]는 새 쪽에서, [data-rs-cover]는 한 쪽 통째로 쓴다.
 *     다크 모드여도 PDF는 밝은 화면으로 뜬다.
 *
 * 공유 시트는 누른 직후에만 열 수 있어서, PDF를 만드는 사이 그 시간이 지나면 'ready'를 돌려주고
 * 토스트의 "보내기" 버튼으로 한 번 더 누르게 한다.
 */
import { toast } from './celebrate.ts';

export type ExportOptions = {
  /** 확장자 없는 파일 이름 */
  fileName: string;
  /** PDF 문서 제목, 글 공유 제목 */
  title: string;
  /** 파일을 못 보낼 때 대신 보낼 글. 없으면 리포트 글을 그대로 쓴다 */
  text?: string;
};

export type ExportResult = 'printed' | 'shared' | 'downloaded' | 'copied' | 'ready' | 'cancelled' | 'failed';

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

// ── 인쇄 ──────────────────────────────────────────

function openDetails(root: HTMLElement) {
  root.querySelectorAll('details').forEach((d) => (d.open = true));
}

/** html2canvas는 번호 목록의 "1." 점을 빼먹어서, 캡처 복제본에서는 번호를 글자로 바꿔 넣는다 */
function numberLists(root: HTMLElement) {
  root.querySelectorAll('ol').forEach((ol) => {
    let n = ol.start || 1;
    [...ol.children].forEach((li) => {
      if (!(li instanceof HTMLLIElement)) return;
      if (li.value) n = li.value;
      const mark = li.ownerDocument.createElement('span');
      mark.className = 'rs-li-num';
      mark.textContent = `${n++}.`;
      li.style.listStyle = 'none';
      li.style.position = 'relative';
      li.prepend(mark);
    });
  });
}

async function imagesReady(root: HTMLElement) {
  await Promise.all([...root.querySelectorAll('img')].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
}

/** 리포트만 남긴 인쇄 화면을 연다. 다크 모드여도 밝게 인쇄한다 */
export async function printReport(el: HTMLElement): Promise<ExportResult> {
  document.getElementById('rs-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'rs-print-root';
  const clone = el.cloneNode(true) as HTMLElement;
  openDetails(clone);
  root.append(clone);
  document.body.append(root);
  await imagesReady(clone);

  const html = document.documentElement;
  const wasDark = html.classList.contains('dark');
  html.classList.remove('dark');
  html.classList.add('rs-printing');
  let done = false;
  const printMedia = window.matchMedia?.('print');
  const cleanup = () => {
    if (done) return;
    done = true;
    root.remove();
    html.classList.remove('rs-printing');
    if (wasDark) html.classList.add('dark');
    window.removeEventListener('afterprint', cleanup);
    printMedia?.removeEventListener?.('change', onMedia);
  };
  const onMedia = (e: MediaQueryListEvent) => {
    if (!e.matches) cleanup();
  };
  window.addEventListener('afterprint', cleanup);
  printMedia?.addEventListener?.('change', onMedia);
  try {
    window.print();
  } catch {
    cleanup();
    return 'failed';
  }
  return 'printed';
}

// ── PDF 만들기 ────────────────────────────────────

const PAGE_W = 595.28; // A4, pt
const PAGE_H = 841.89;
const MARGIN_X = 32;
const MARGIN_Y = 36;
const SHEET_PX = 720; // .rs-capture 폭
const PT_PER_PX = (PAGE_W - MARGIN_X * 2) / SHEET_PX;
const PAGE_PX = Math.floor((PAGE_H - MARGIN_Y * 2) / PT_PER_PX);

type Layout = { height: number; cuts: number[]; tops: number[]; forced: number[] };

/** 쪽을 나눠도 되는 높이들. 옆으로 나란히 놓인 묶음은 통째로, 위아래로 쌓인 묶음은 안으로 들어가며 모은다 */
function measure(sheet: HTMLElement): Layout {
  const base = sheet.getBoundingClientRect().top;
  const cuts: number[] = [];
  const tops: number[] = [];
  const forced: number[] = [];
  const visit = (node: Element, depth: number) => {
    const kids = [...node.children].filter((c) => (c as HTMLElement).offsetParent !== null || getComputedStyle(c).position === 'fixed');
    const rects = kids.map((c) => c.getBoundingClientRect()).filter((r) => r.height > 0);
    const sorted = [...rects].sort((a, b) => a.top - b.top);
    const sideBySide = sorted.some((r, i) => i > 0 && r.top < sorted[i - 1].bottom - 1);
    if (sideBySide) return;
    kids.forEach((c) => {
      const r = c.getBoundingClientRect();
      if (!r.height) return;
      cuts.push(r.bottom - base);
      tops.push(r.top - base);
      if (c.hasAttribute('data-rs-break')) forced.push(r.top - base);
      if (c.hasAttribute('data-rs-cover')) forced.push(r.bottom - base);
      if (depth < 6 && r.height > PAGE_PX * 0.4) visit(c, depth + 1);
    });
  };
  visit(sheet, 0);
  return { height: sheet.getBoundingClientRect().height, cuts: cuts.sort((a, b) => a - b), tops: tops.sort((a, b) => a - b), forced: forced.sort((a, b) => a - b) };
}

/** [시작, 끝) 픽셀 구간들로 나눈다 */
function paginate({ height, cuts, tops, forced }: Layout): [number, number][] {
  const pages: [number, number][] = [];
  let start = 0;
  while (start < height - 4) {
    const limit = start + PAGE_PX;
    const force = forced.find((y) => y > start + 8 && y <= limit);
    let end: number;
    if (force !== undefined) end = force;
    else if (limit >= height) end = height;
    else {
      const fit = cuts.filter((y) => y > start + PAGE_PX * 0.35 && y <= limit);
      end = fit.length ? fit[fit.length - 1] : limit;
    }
    pages.push([start, Math.ceil(end)]);
    // 다음 쪽은 다음 덩어리 윗변에서 (사이 여백을 건너뛴다)
    const next = tops.find((y) => y >= end - 1 && y < end + 40);
    start = Math.max(end, next !== undefined ? Math.floor(next) : end);
  }
  return pages;
}

const enc = new TextEncoder();

function base64Bytes(dataUrl: string) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function pdfText(s: string) {
  // 한글 제목은 UTF-16BE 16진수 문자열로
  let hex = 'FEFF';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    const units = code > 0xffff ? [0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff)] : [code];
    units.forEach((u) => (hex += u.toString(16).padStart(4, '0').toUpperCase()));
  }
  return `<${hex}>`;
}

/** JPEG 쪽 그림들을 A4 PDF로 묶는다. 그림만 담는 간단한 PDF라 따로 라이브러리를 쓰지 않는다 */
function buildPdf(pages: { jpeg: Uint8Array; w: number; h: number; drawW: number; drawH: number }[], title: string) {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(bytes);
    size += bytes.length;
  };
  const obj = (n: number, body: string) => {
    offsets[n] = size;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // 바이너리 파일 표시
  const count = pages.length;
  // 1: Catalog, 2: Pages, 3: Info, 그다음 쪽마다 Page, Contents, Image 세 개씩
  const pageNo = (i: number) => 4 + i * 3;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${pageNo(i)} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title ${pdfText(title)} /Producer (career-center) >>`);
  pages.forEach((p, i) => {
    const n = pageNo(i);
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    const x = ((PAGE_W - p.drawW) / 2).toFixed(2);
    const y = (PAGE_H - MARGIN_Y - p.drawH).toFixed(2);
    const stream = `q ${p.drawW.toFixed(2)} 0 0 ${p.drawH.toFixed(2)} ${x} ${y} cm /Im0 Do Q`;
    obj(n + 1, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    offsets[n + 2] = size;
    push(`${n + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
    push(p.jpeg);
    push('\nendstream\nendobj\n');
  });
  const total = 4 + count * 3;
  const xref = size;
  let table = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(table);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

/** 리포트를 A4 PDF로 만든다 */
export async function makeReportPdf(el: HTMLElement, opts: Pick<ExportOptions, 'title'>): Promise<Blob> {
  const { default: html2canvas } = await import('html2canvas-pro');
  await document.fonts?.ready;
  let layout: Layout | null = null;
  const scale = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const canvas = await html2canvas(el, {
    scale,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
    windowWidth: 1024,
    onclone: (doc, cloned) => {
      doc.documentElement.classList.remove('dark');
      cloned.classList.add('rs-capture');
      openDetails(cloned);
      numberLists(cloned);
      layout = measure(cloned);
    },
  });
  const lay: Layout = layout ?? { height: canvas.height / scale, cuts: [], tops: [], forced: [] };
  const ratio = canvas.width / SHEET_PX; // 캔버스 픽셀 / CSS 픽셀
  const pages = paginate(lay).map(([a, b]) => {
    const sy = Math.round(a * ratio);
    const sh = Math.max(1, Math.min(canvas.height - sy, Math.round((b - a) * ratio)));
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = sh;
    const ctx = slice.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, slice.width, sh);
    ctx.drawImage(canvas, 0, sy, canvas.width, sh, 0, 0, canvas.width, sh);
    const jpeg = base64Bytes(slice.toDataURL('image/jpeg', 0.9));
    return { jpeg, w: slice.width, h: sh, drawW: (slice.width / ratio) * PT_PER_PX, drawH: (sh / ratio) * PT_PER_PX };
  });
  return buildPdf(pages, opts.title);
}

// ── 저장과 공유 ───────────────────────────────────

const safeName = (name: string) => `${name.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 80) || 'report'}.pdf`;

/** 방금 만든 PDF. 공유 시트를 놓쳐서 다시 누를 때 바로 쓴다 */
let cached: { el: HTMLElement; file: File; at: number } | null = null;

async function pdfFile(el: HTMLElement, opts: ExportOptions) {
  if (cached && cached.el === el && Date.now() - cached.at < 60_000) return cached.file;
  const blob = await makeReportPdf(el, opts);
  const file = new File([blob], safeName(opts.fileName), { type: 'application/pdf' });
  cached = { el, file, at: Date.now() };
  return file;
}

const canShareFile = (file: File) => typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });

async function shareFile(file: File, opts: ExportOptions): Promise<ExportResult> {
  try {
    await navigator.share({ files: [file], title: opts.title });
    return 'shared';
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError') {
      // 만드는 사이 누른 효과가 끝났다. 토스트 버튼으로 한 번 더 누르게 한다
      toast('PDF를 만들었어요', '보내기를 누르면 공유 창이 열려요', { ms: 12000, action: { label: '보내기', run: () => void navigator.share({ files: [file], title: opts.title }).catch(() => undefined) } });
      return 'ready';
    }
    return 'failed';
  }
}

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 앱에서 PDF를 캐시 폴더에 쓰고 기기 공유 시트를 연다. 플러그인이 없으면 null */
async function shareNative(file: File, opts: ExportOptions): Promise<ExportResult | null> {
  const cap = nativeBridge();
  if (!cap) return null;
  const { uri } = (await cap.nativePromise!('Filesystem', 'writeFile', { path: file.name, data: await blobBase64(file), directory: 'CACHE', recursive: true })) as { uri: string };
  try {
    await cap.nativePromise!('Share', 'share', { title: opts.title, dialogTitle: opts.title, files: [uri] });
    return 'shared';
  } catch (e) {
    // 공유 창을 그냥 닫으면 "Share canceled"로 끝난다
    return /cancel/i.test(e instanceof Error ? e.message : String(e)) ? 'cancelled' : 'failed';
  }
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function reportText(el: HTMLElement, opts: ExportOptions) {
  if (opts.text) return opts.text;
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.rs-screen-only, button, .btn').forEach((n) => n.remove());
  return (clone.innerText || clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}

/** "PDF로 저장" */
export async function saveReportPdf(el: HTMLElement, opts: ExportOptions): Promise<ExportResult> {
  if (!isNativeApp()) return printReport(el);
  try {
    const file = await pdfFile(el, opts);
    return (await shareNative(file, opts)) ?? (canShareFile(file) ? await shareFile(file, opts) : 'failed');
  } catch {
    return 'failed';
  }
}

/** "공유" */
export async function shareReport(el: HTMLElement, opts: ExportOptions): Promise<ExportResult> {
  try {
    const file = await pdfFile(el, opts);
    const native = await shareNative(file, opts);
    if (native && native !== 'failed') return native;
    if (canShareFile(file)) return await shareFile(file, opts);
    if (!isNativeApp() && !navigator.share) {
      download(file);
      return 'downloaded';
    }
  } catch {
    /* PDF를 못 만들면 글로 보낸다 */
  }
  const text = reportText(el, opts);
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: opts.title, text });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(`${opts.title}\n\n${text}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}
