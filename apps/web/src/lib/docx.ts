/**
 * 글을 Word 문서(.docx)로 만든다 (docx 라이브러리). 라이브러리는 내려받을 때만 불러온다.
 * 문단(굵게, 크기, 가운데, 색)과 테두리 있는 표만 쓴다. 양식 맞춤 답과 이력서(표준형, 심플)를 내려받을 때 쓴다.
 */

export type DocParagraph =
  /** keepNext: 다음 문단과 같은 쪽에 둔다 (제목이 쪽 끝에 혼자 남지 않게) */
  | { text: string; bold?: boolean; gapBefore?: boolean; size?: number; center?: boolean; color?: string; keepNext?: boolean }
  /** 표. 첫 줄을 머리 줄로 칠할지 고를 수 있다. 칸 안의 줄바꿈은 문단으로 나눈다 */
  | { table: string[][]; headerRow?: boolean; headerCol?: boolean; widths?: number[] };

// Word가 받지 않는 제어 문자는 뺀다
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const FONT = 'Malgun Gothic';
const LANG = { value: 'ko-KR', eastAsia: 'ko-KR' };

export async function makeDocx(paras: DocParagraph[]): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } = await import('docx');

  // 글 안의 줄바꿈은 Word 줄바꿈으로 (그냥 두면 한 줄로 붙는다)
  const runs = (text: string, o: { bold?: boolean; size?: number; color?: string } = {}) =>
    clean(text)
      .split(/\r?\n/)
      .map((t, i) => new TextRun({ text: t, break: i > 0 ? 1 : undefined, font: FONT, bold: o.bold, color: o.color?.replace('#', ''), size: o.size ?? 22, language: LANG }));

  // wordWrap: 줄 끝에서 낱말 중간을 자르지 않는다 (한글 문서에서 Word가 영어 낱말을 글자 단위로 자르는 것 막기)
  const para = (p: Extract<DocParagraph, { text: string }>) =>
    new Paragraph({
      keepNext: p.keepNext,
      wordWrap: true,
      spacing: p.gapBefore ? { before: 360 } : undefined,
      alignment: p.center ? AlignmentType.CENTER : undefined,
      children: runs(p.text, p),
    });

  const table = (t: Extract<DocParagraph, { table: string[][] }>) => {
    const border = { style: BorderStyle.SINGLE, size: 6, space: 0, color: '9AA0A6' };
    const cols = Math.max(...t.table.map((r) => r.length));
    const widths = t.widths ?? Array.from({ length: cols }, () => Math.floor(9000 / cols));
    const rows = t.table.map(
      (r, ri) =>
        new TableRow({
          cantSplit: true,
          children: r.map((cell, ci) => {
            const head = (t.headerRow && ri === 0) || (t.headerCol && ci === 0);
            return new TableCell({
              width: { size: widths[ci] ?? 0, type: WidthType.DXA },
              // 마지막 칸이 모자라면 남은 칸을 합친다
              columnSpan: ci === r.length - 1 && r.length < cols ? cols - r.length + 1 : undefined,
              shading: head ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F3F5' } : undefined,
              children: (cell || ' ').split(/\r?\n/).map((l) => new Paragraph({ wordWrap: true, children: runs(l, { bold: head, size: 20 }) })),
            });
          }),
        }),
    );
    return new Table({
      rows,
      columnWidths: widths,
      width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      borders: { top: border, left: border, bottom: border, right: border, insideHorizontal: border, insideVertical: border },
      margins: { top: 60, bottom: 60, left: 100, right: 100 },
    });
  };

  // 표 바로 뒤에 빈 문단이 있어야 Word가 표끼리 붙이지 않는다
  const children = paras.flatMap((p) => ('table' in p ? [table(p), new Paragraph({})] : [para(p)]));
  const doc = new Document({
    creator: '커리어센터',
    styles: { default: { document: { run: { font: FONT, size: 22, language: LANG } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440, header: 720, footer: 720, gutter: 0 } } },
        children,
      },
    ],
  });
  return Packer.toBlob(doc);
}
