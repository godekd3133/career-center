import type { ResumeDoc, ResumeTemplateId } from '@cc/core';
import { isNativeApp, saveReportPdf, type ExportResult } from './exportReport.ts';
import { makeDocx, type DocParagraph } from './docx.ts';
import { saveFile } from './download.ts';

/**
 * 이력서 내보내기.
 * - PDF: 웹과 데스크톱은 이력서 한 장만 남긴 인쇄 화면(여백 없는 A4)을 연다. 인쇄 창에서 "PDF로 저장"을 고르면 글자가 살아 있는 PDF가 된다.
 *   휴대폰 앱은 리포트 내보내기(exportReport)로 그림 PDF를 만들어 공유 시트로 넘긴다.
 * - Word: 표준형과 경력기술서는 표로, 나머지는 심플 모양(제목과 문단)으로 만든다. 꾸민 모양은 PDF로 받는다.
 */

export async function printResume(el: HTMLElement): Promise<ExportResult> {
  document.getElementById('rv-print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'rv-print-root';
  root.append(el.cloneNode(true));
  document.body.append(root);
  await Promise.all([...root.querySelectorAll('img')].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
  const html = document.documentElement;
  const wasDark = html.classList.contains('dark');
  html.classList.remove('dark');
  html.classList.add('rv-printing');
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    root.remove();
    html.classList.remove('rv-printing');
    if (wasDark) html.classList.add('dark');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  try {
    window.print();
  } catch {
    cleanup();
    return 'failed';
  }
  return 'printed';
}

export function saveResumePdf(el: HTMLElement, fileName: string, title: string): Promise<ExportResult> {
  return isNativeApp() ? saveReportPdf(el, { fileName, title }) : printResume(el);
}

/** Word 문서 내용. 표준형은 인적 사항과 섹션을 표로 */
export function resumeDocxParagraphs(doc: ResumeDoc, template: ResumeTemplateId, leadNumbers = false): DocParagraph[] {
  if (template === 'career') return careerDocx(doc, leadNumbers);
  if (template === 'standard') {
    const out: DocParagraph[] = [
      { text: '이 력 서', bold: true, size: 40, center: true },
      { table: [['이름', doc.name], ['지원 분야', doc.headline], ...doc.contacts.map((c) => [c.label, c.value])], headerCol: true, widths: [1800, 7200] },
    ];
    for (const s of doc.sections) {
      out.push({ text: s.title, bold: true, size: 24, gapBefore: true, keepNext: true });
      if (s.kind === 'text') out.push({ table: [[s.text]], widths: [9000] });
      else if (s.kind === 'tags') out.push({ table: [[s.tags.join(', ')]], widths: [9000] });
      else
        out.push({
          table: [[s.key === 'education' ? '학교' : '내용', '소속과 기간', s.key === 'education' ? '비고' : '한 일과 결과'], ...s.entries.map((e) => [e.title, e.meta, e.bullets.join('\n')])],
          headerRow: true,
          widths: [2400, 2200, 4400],
        });
    }
    return out;
  }
  const out: DocParagraph[] = [{ text: doc.name || '이름', bold: true, size: 40 }];
  if (doc.headline) out.push({ text: doc.headline, size: 24, color: '#5c636e' });
  if (doc.contacts.length) out.push({ text: doc.contacts.map((c) => `${c.label} ${c.value}`).join('   '), size: 20 });
  for (const s of doc.sections) {
    out.push({ text: s.title, bold: true, size: 26, gapBefore: true, keepNext: true });
    if (s.kind === 'text') s.text.split(/\n+/).forEach((text) => out.push({ text }));
    else if (s.kind === 'tags') out.push({ text: s.tags.join(', ') });
    else
      s.entries.forEach((e) => {
        out.push({ text: e.meta ? `${e.title}  (${e.meta})` : e.title, bold: true, keepNext: true });
        e.bullets.forEach((b) => out.push({ text: `- ${b}` }));
        if (e.link) out.push({ text: e.link, size: 20 });
      });
  }
  return out;
}

/** 경력기술서: 프로젝트마다 표 하나 (프로젝트, 기간, 소속, 역할, 한 일, 성과). 숫자 앞으로 보기면 성과를 한 일보다 먼저 */
function careerDocx(doc: ResumeDoc, leadNumbers: boolean): DocParagraph[] {
  const out: DocParagraph[] = [{ text: '경 력 기 술 서', bold: true, size: 40, center: true }];
  const who = [doc.name, doc.headline].filter(Boolean).join(', ');
  if (who) out.push({ text: who, bold: true, size: 24, center: true });
  if (doc.contacts.length) out.push({ text: doc.contacts.map((c) => `${c.label} ${c.value}`).join('   '), size: 20, center: true });
  for (const s of doc.sections) {
    out.push({ text: s.key === 'intro' ? '경력 요약' : s.title, bold: true, size: 26, gapBefore: true, keepNext: true });
    if (s.kind === 'text') out.push({ text: s.text });
    else if (s.kind === 'tags') out.push({ text: s.tags.join(', ') });
    else
      s.entries.forEach((e) => {
        const p = e.parts;
        if (!p) {
          out.push({ text: e.meta ? `${e.title}  (${e.meta})` : e.title, bold: true, keepNext: true });
          e.bullets.forEach((b) => out.push({ text: `- ${b}` }));
          return;
        }
        const did: string[] = p.did.length ? ['한 일', p.did.map((x) => `- ${x}`).join('\n')] : [];
        const result: string[] = p.result.length ? ['성과', p.result.map((x) => `- ${x}`).join('\n')] : [];
        const rows: string[][] = [['프로젝트', e.title]];
        if (p.period) rows.push(['기간', p.period]);
        if (p.org) rows.push(['소속', p.org]);
        if (p.role) rows.push(['역할', p.role]);
        for (const r of leadNumbers ? [result, did] : [did, result]) if (r.length) rows.push(r);
        if (e.link) rows.push(['링크', e.link]);
        out.push({ table: rows, headerCol: true, widths: [1600, 7400] });
      });
  }
  return out;
}

export async function saveResumeDocx(doc: ResumeDoc, template: ResumeTemplateId, fileName: string, leadNumbers = false) {
  return saveFile(await makeDocx(resumeDocxParagraphs(doc, template, leadNumbers)), `${fileName}.docx`);
}
