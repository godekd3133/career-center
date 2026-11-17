/**
 * 글을 Word 문서(.docx)로 만든다. 라이브러리 없이, 압축하지 않은 zip에 최소한의 문서 파일 세 개만 담는다.
 * 문단(굵게, 크기, 가운데, 색)과 테두리 있는 표만 쓴다. 양식 맞춤 답과 이력서(표준형, 심플)를 내려받을 때 쓴다.
 */

export type DocParagraph =
  /** keepNext: 다음 문단과 같은 쪽에 둔다 (제목이 쪽 끝에 혼자 남지 않게) */
  | { text: string; bold?: boolean; gapBefore?: boolean; size?: number; center?: boolean; color?: string; keepNext?: boolean }
  /** 표. 첫 줄을 머리 줄로 칠할지 고를 수 있다. 칸 안의 줄바꿈은 문단으로 나눈다 */
  | { table: string[][]; headerRow?: boolean; headerCol?: boolean; widths?: number[] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const FONT = '<w:rFonts w:ascii="Malgun Gothic" w:hAnsi="Malgun Gothic" w:eastAsia="Malgun Gothic" w:cs="Malgun Gothic"/>';
// rPr 안에서 lang은 크기(sz) 뒤에 와야 Word가 문서를 고장 났다고 하지 않는다
const LANG = '<w:lang w:val="ko-KR" w:eastAsia="ko-KR"/>';
// 줄 끝에서 낱말 중간을 자르지 않는다 (한글 문서에서 Word가 영어 낱말을 글자 단위로 자르는 것 막기)
const KEEP_WORDS = '<w:wordWrap w:val="0"/>';

function run(text: string, o: { bold?: boolean; size?: number; color?: string } = {}) {
  const rpr = `<w:rPr>${FONT}${o.bold ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color.replace('#', '')}"/>` : ''}<w:sz w:val="${o.size ?? 22}"/>${LANG}</w:rPr>`;
  // 글 안의 줄바꿈은 Word 줄바꿈으로 (그냥 두면 한 줄로 붙는다)
  const body = text
    .split(/\r?\n/)
    .map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`)
    .join('<w:br/>');
  return `<w:r>${rpr}${body}</w:r>`;
}

function para(p: Extract<DocParagraph, { text: string }>) {
  const props = [p.keepNext ? '<w:keepNext/>' : '', KEEP_WORDS, p.gapBefore ? '<w:spacing w:before="360"/>' : '', p.center ? '<w:jc w:val="center"/>' : ''].join('');
  return `<w:p><w:pPr>${props}</w:pPr>${run(p.text, p)}</w:p>`;
}

function table(t: Extract<DocParagraph, { table: string[][] }>) {
  const border = (side: string) => `<w:${side} w:val="single" w:sz="6" w:space="0" w:color="9AA0A6"/>`;
  const cols = Math.max(...t.table.map((r) => r.length));
  const widths = t.widths ?? Array.from({ length: cols }, () => Math.floor(9000 / cols));
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const rows = t.table
    .map((r, ri) => {
      const cells = r
        .map((cell, ci) => {
          const head = (t.headerRow && ri === 0) || (t.headerCol && ci === 0);
          const shade = head ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F3F5"/>' : '';
          // 마지막 칸이 모자라면 남은 칸을 합친다
          const span = ci === r.length - 1 && r.length < cols ? `<w:gridSpan w:val="${cols - r.length + 1}"/>` : '';
          const lines = (cell || ' ').split(/\r?\n/);
          return `<w:tc><w:tcPr><w:tcW w:w="${widths[ci] ?? 0}" w:type="dxa"/>${span}${shade}</w:tcPr>${lines.map((l) => `<w:p><w:pPr>${KEEP_WORDS}</w:pPr>${run(l, { bold: head, size: 20 })}</w:p>`).join('')}</w:tc>`;
        })
        .join('');
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
    })
    .join('');
  const props = `<w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>`;
  // 표 바로 뒤에 빈 문단이 있어야 Word가 표끼리 붙이지 않는다
  return `<w:tbl>${props}${grid}${rows}</w:tbl><w:p/>`;
}

function documentXml(paras: DocParagraph[]): string {
  const body = paras.map((p) => ('table' in p ? table(p) : para(p))).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

let crcTable: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of data) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** 압축하지 않은(STORE) zip */
function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // 이름이 UTF-8
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, f.data);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(14, 0x21, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, f.data.length, true);
    dir.setUint32(24, f.data.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const dirSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function makeDocx(paras: DocParagraph[]): Blob {
  const enc = new TextEncoder();
  const bytes = zip([
    { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
    { name: '_rels/.rels', data: enc.encode(RELS) },
    { name: 'word/document.xml', data: enc.encode(documentXml(paras)) },
  ]);
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/** 휴대폰 앱이면 공유 시트로("파일에 저장"), 아니면 내려받기로 */
export async function saveFile(blob: Blob, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], fileName, { type: blob.type });
  const native = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
  if (native && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
