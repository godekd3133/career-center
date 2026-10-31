import { contentImages, htmlToText } from '../extract.ts';

/** 공고 한 건의 본문. 글이 없고 그림만 있는 공고(포스터)는 images만 채운다 */
export interface CareerDetail {
  text: string;
  images: string[];
}

/** HTML이든 그냥 글이든 줄 글로. 표는 칸마다 줄을 바꿔 칸 내용이 붙지 않게 한다 */
export function toText(s: string | null | undefined): string {
  const v = (s ?? '').replace(/\r/g, '').trim();
  if (!v) return '';
  if (!/<[a-z][^>]*>/i.test(v)) return v.replace(/\t/g, ' ').replace(/\n{3,}/g, '\n\n');
  // 원문 HTML 안의 줄바꿈은 줄이 아니다 (줄은 블록 태그와 <br>로 나뉜다)
  // 블록마다 생기는 빈 줄과 내용 없는 글머리표 줄(빈 <li>)은 걷어낸다
  return htmlToText(v.replace(/\s*\n\s*/g, ' ').replace(/<\/t[dh]>/gi, '\n'))
    .split('\n')
    .filter((l) => l.trim() && !/^[-•·▪*]$/.test(l.trim()))
    .join('\n');
}

/** class가 맞는 첫 요소의 안쪽 HTML (같은 태그가 안에 겹쳐 있어도 짝을 맞춘다) */
export function innerOf(html: string, cls: string): string {
  const open = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bclass="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'i').exec(html);
  if (!open) return '';
  const tag = open[1].toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = open.index + open[0].length;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(open.index + open[0].length, m.index);
  }
  return html.slice(open.index + open[0].length);
}

export interface Part {
  /** 직무가 여럿인 공고의 직무 이름 */
  title?: string;
  duties?: string;
  requirements?: string;
  preferred?: string;
  /** 그 밖의 구역 (근무지, 지원 자격 등) */
  extra?: [string, string][];
}

/** 구역별 글을 원문 읽기(/v1/posting)와 같은 모양([주요 업무] …)으로 묶는다 */
export function composeParts(parts: Part[], tail: [string, string][] = []): string {
  const block = (label: string, body?: string) => {
    const t = toText(body);
    return t ? `[${label}]\n${t}` : '';
  };
  const many = parts.length > 1;
  const out = parts.map((p) =>
    [
      many || p.title ? (p.title ? `■ ${p.title.trim()}` : '') : '',
      block('주요 업무', p.duties),
      block('자격요건', p.requirements),
      block('우대사항', p.preferred),
      ...(p.extra ?? []).map(([k, v]) => block(k, v)),
    ]
      .filter(Boolean)
      .join('\n\n'),
  );
  // 직무 이름만 있고 내용이 없는 칸은 버린다
  const filled = out.filter((s) => s.includes('['));
  return [...filled, ...tail.map(([k, v]) => block(k, v))].filter(Boolean).join('\n\n').slice(0, 20000);
}

/** HTML 본문에서 글과 그림을 함께 꺼낸다 */
export function fromHtml(html: string, baseUrl: string): CareerDetail {
  return { text: toText(html).slice(0, 20000), images: contentImages(html, baseUrl) };
}

/** 글도 그림도 없으면 null */
export const orNull = (d: CareerDetail): CareerDetail | null => (d.text.trim().length >= 20 || d.images.length ? d : null);
