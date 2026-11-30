const MAX_MB = 20;
const MAX_PAGES = 40;

export type Extracted = { text: string; note?: string };

/** pdf.js 오류를 사람이 읽을 수 있는 말로 바꾼다 */
function pdfError(e: unknown) {
  const name = e instanceof Error ? e.name : '';
  if (name === 'PasswordException') return new Error('암호가 걸린 PDF는 읽을 수 없어요. 암호를 풀고 다시 저장한 파일을 골라 주세요.');
  if (name === 'InvalidPDFException' || name === 'MissingPDFException') return new Error('파일이 손상됐거나 PDF가 아니에요. 다른 파일을 골라 주세요.');
  return new Error('파일을 읽지 못했어요. 내용을 복사해 붙여 넣어 주세요.');
}

/** 이력서/포트폴리오 파일에서 텍스트를 꺼낸다. 파일은 이 기기 안에서만 읽고 업로드하지 않는다. */
export async function extractText(file: File): Promise<Extracted> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`${MAX_MB}MB보다 큰 파일은 읽을 수 없어요. 더 작은 파일을 고르거나 내용을 복사해 붙여 넣어 주세요.`);
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    // 한글 PDF는 글자표(cmaps)가 있어야 글자가 나온다. 앱과 함께 실린 /pdfjs/에서 읽는다 (vite.config.ts)
    const assets = `${import.meta.env.BASE_URL}pdfjs/`;
    const task = pdfjs.getDocument({ data: await file.arrayBuffer(), cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/` });
    try {
      const doc = await task.promise;
      const pages: string[] = [];
      for (let i = 1; i <= Math.min(doc.numPages, MAX_PAGES); i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        // pdf.js가 낱말 사이 공백은 따로 넣어 주므로 그대로 붙이고, 줄 끝(hasEOL)에서만 줄을 바꾼다
        pages.push(content.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join(''));
        page.cleanup();
      }
      const text = pages.join('\n\n').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
      const note = doc.numPages > MAX_PAGES ? `${doc.numPages}쪽 중 앞 ${MAX_PAGES}쪽만 읽었어요. 뒤쪽에 중요한 내용이 있다면 복사해 붙여 넣어 주세요.` : undefined;
      return { text, note };
    } catch (e) {
      throw pdfError(e);
    } finally {
      void task.destroy();
    }
  }
  return { text: (await file.text()).trim() };
}
