import { Fragment, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import privacyMd from '../../../../docs/legal/개인정보처리방침.md?raw';
import termsMd from '../../../../docs/legal/이용약관.md?raw';
import '../legal.css';

/**
 * 개인정보처리방침과 이용약관. 원문은 docs/legal/*.md 하나만 두고 앱과 공개 페이지(public/privacy.html, terms.html)가 같이 쓴다.
 * 이 문서들에 쓰는 만큼(제목, 문단, 목록, 표, 굵게)만 읽는 작은 변환기로 그린다.
 */

type Block =
  | { kind: 'h'; level: number; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] };

const LIST = /^(-|\d+\.)\s+/;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function parseLegal(md: string): Block[] {
  const lines = md.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const out: Block[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      out.push({ kind: 'h', level: h[1].length, text: h[2] });
      i++;
    } else if (line.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      out.push({ kind: 'table', head: cells(rows[0]), rows: rows.slice(2).map(cells) });
    } else if (LIST.test(line)) {
      const items: string[] = [];
      const ordered = !line.startsWith('-');
      while (i < lines.length && LIST.test(lines[i])) items.push(lines[i++].replace(LIST, ''));
      out.push({ kind: 'list', ordered, items });
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\||-\s|\d+\.\s)/.test(lines[i])) para.push(lines[i++].trim());
      out.push({ kind: 'p', text: para.join(' ') });
    }
  }
  return out;
}

/** **굵게**만 살린다 */
function inline(text: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <Fragment key={i}>{part}</Fragment>));
}

const DOCS = {
  privacy: { md: privacyMd, other: 'terms', otherLabel: '이용약관 보기' },
  terms: { md: termsMd, other: 'privacy', otherLabel: '개인정보처리방침 보기' },
} as const;

export function LegalPage({ doc }: { doc: string }) {
  const d = DOCS[doc === 'terms' ? 'terms' : 'privacy'];
  const blocks = parseLegal(d.md);
  const back = () => (history.length > 1 ? history.back() : (location.hash = '#/me/settings'));
  return (
    <div className="page legal">
      <div className="legal-top">
        <button className="back small link-btn" onClick={back}>
          <ArrowLeft size={16} /> 돌아가기
        </button>
        <a className="small" href={`#/legal/${d.other}`}>
          {d.otherLabel}
        </a>
      </div>
      {blocks.map((b, i) => {
        if (b.kind === 'h') return b.level === 1 ? <h1 key={i}>{inline(b.text)}</h1> : b.level === 2 ? <h2 key={i}>{inline(b.text)}</h2> : <h3 key={i}>{inline(b.text)}</h3>;
        if (b.kind === 'p') return <p key={i}>{inline(b.text)}</p>;
        if (b.kind === 'list') {
          const items = b.items.map((t, j) => <li key={j}>{inline(t)}</li>);
          return b.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return (
          <div key={i} className="legal-table">
            <table>
              <thead>
                <tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
