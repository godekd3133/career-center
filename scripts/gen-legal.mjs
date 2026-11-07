// 개인정보처리방침과 이용약관(docs/legal/*.md)으로 스토어 제출용 공개 페이지를 만든다.
// 앱 안 화면은 같은 md를 직접 읽어 그린다 (apps/web/src/pages/Legal.tsx). 문서를 고치면 이 스크립트를 다시 돌린다.
//   node scripts/gen-legal.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DOCS = [
  { src: 'docs/legal/개인정보처리방침.md', out: 'apps/web/public/privacy.html', other: { href: 'terms.html', label: '이용약관' } },
  { src: 'docs/legal/이용약관.md', out: 'apps/web/public/terms.html', other: { href: 'privacy.html', label: '개인정보처리방침' } },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** 이 문서들에 쓰는 만큼만 읽는 작은 Markdown 변환기 (제목, 문단, 목록, 표, 굵게) */
function toHtml(md) {
  const lines = md.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const out = [];
  let title = '';
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      if (h[1].length === 1 && !title) title = h[2];
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      i++;
      continue;
    }
    if (line.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const [head, , ...body] = rows;
      out.push(
        `<div class="table"><table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body
          .map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      );
      continue;
    }
    const list = line.match(/^(-|\d+\.)\s+/);
    if (list) {
      const ordered = list[1] !== '-';
      const items = [];
      while (i < lines.length && /^(-|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^(-|\d+\.)\s+/, ''));
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\||-\s|\d+\.\s)/.test(lines[i])) para.push(lines[i++].trim());
    out.push(`<p>${inline(para.join(' '))}</p>`);
  }
  return { title, body: out.join('\n') };
}

const page = (title, body, other) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<style>
:root { --bg: #f4f3fa; --surface: #ffffff; --ink: #1d1b2c; --muted: #6d6987; --line: #e7e4f2; --primary: #6c4ef6; color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --bg: #14121f; --surface: #211e31; --ink: #f3f1fb; --muted: #a9a4c4; --line: #34304a; --primary: #8f7bff; color-scheme: dark; } }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.7 -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Pretendard', 'Malgun Gothic', 'Noto Sans KR', sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
main { max-width: 760px; margin: 0 auto; padding: 24px 16px 64px; }
nav { display: flex; justify-content: flex-end; font-size: 0.9rem; }
a { color: var(--primary); }
h1 { font-size: 1.6rem; line-height: 1.3; margin: 16px 0 24px; }
h2 { font-size: 1.15rem; margin: 36px 0 12px; padding-top: 20px; border-top: 1px solid var(--line); }
h3 { font-size: 1rem; margin: 24px 0 8px; }
p, li { color: var(--ink); }
ul, ol { padding-left: 1.3em; }
li + li { margin-top: 4px; }
.table { overflow-x: auto; margin: 12px 0; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
table { border-collapse: collapse; width: 100%; font-size: 0.88rem; line-height: 1.55; }
th, td { text-align: left; vertical-align: top; padding: 10px 12px; border-bottom: 1px solid var(--line); min-width: 7em; }
th { color: var(--muted); font-weight: 600; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
</style>
</head>
<body>
<main>
<nav><a href="${other.href}">${other.label} 보기</a></nav>
${body}
</main>
</body>
</html>
`;

for (const d of DOCS) {
  const { title, body } = toHtml(readFileSync(join(root, d.src), 'utf8'));
  writeFileSync(join(root, d.out), page(title, body, d.other));
  console.log(`${d.out} 만들었어요`);
}
