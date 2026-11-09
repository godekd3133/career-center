import { AlignmentType, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { resumeLines, type Profile } from '@cc/core';

/**
 * 이력서 초안을 Word 파일(.docx)로 만든다 (docx 라이브러리). 사용자가 "이력서에 넣기"로 고른 것만 담는다.
 * 회사 양식에 옮겨 붙이기 쉽게 꾸밈 없이 제목, 경험, 자격증, 기술 순으로 둔다.
 */
export async function resumeDocx(profile: Profile): Promise<Blob> {
  const r = resumeLines(profile);
  const body: Paragraph[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.LEFT, children: [new TextRun(`${profile.name || '이름'} 이력서`)] }),
  ];
  if (profile.desiredRoles.length) body.push(new Paragraph({ children: [new TextRun({ text: `희망 직무: ${profile.desiredRoles.join(', ')}`, color: '555555' })] }));
  if (r.experiences.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 80 }, children: [new TextRun('경험')] }));
    for (const e of r.experiences) {
      body.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 40 },
          children: [new TextRun(e.title), ...(e.meta ? [new TextRun({ text: `  ${e.meta}`, size: 20, color: '777777', bold: false })] : [])],
        }),
      );
      for (const b of e.bullets) body.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(b)] }));
      if (e.link) body.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun('결과물: '), new ExternalHyperlink({ link: e.link, children: [new TextRun({ text: e.link, style: 'Hyperlink' })] })] }));
    }
  }
  if (r.certs.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 80 }, children: [new TextRun('자격증')] }));
    for (const c of r.certs) body.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(c)] }));
  }
  if (profile.skills.length) {
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 320, after: 80 }, children: [new TextRun('기술')] }));
    body.push(new Paragraph({ children: [new TextRun(profile.skills.join(', '))] }));
  }
  const doc = new Document({
    creator: '커리어센터',
    title: `${profile.name || ''} 이력서`.trim(),
    // 한글이 깨지지 않게 Windows와 Mac에 기본으로 있는 한글 글꼴을 쓴다
    styles: { default: { document: { run: { font: { ascii: 'Malgun Gothic', eastAsia: '맑은 고딕', hAnsi: 'Malgun Gothic' }, size: 22 } } } },
    sections: [{ children: body }],
  });
  return Packer.toBlob(doc);
}
