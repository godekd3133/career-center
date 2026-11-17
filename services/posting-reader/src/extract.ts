/**
 * 채용 사이트 공고 페이지에서 본문을 꺼낸다.
 * 사이트마다 본문 위치가 달라서, 먼저 사이트별 위치(구조화 데이터, 본문 프레임)를 찾고
 * 그다음 "주요업무, 자격요건, 우대사항" 같은 제목으로 구역을 나눈다.
 */

export type SectionKey = 'intro' | 'duties' | 'requirements' | 'preferred' | 'benefits' | 'process';

export interface Posting {
  url: string;
  source: string;
  title: string;
  sections: Partial<Record<SectionKey, string>>;
  /** 구역으로 나누지 못했을 때를 포함한 본문 전체 (정리된 글) */
  text: string;
  /** 본문 안에 그림이 몇 장 있었는지. 글이 짧고 그림이 많으면 그림으로만 올린 공고다 */
  images: number;
  /** 공고 본문 그림 주소 (대기업 공고는 내용을 그림으로 올리는 경우가 많다) */
  imageUrls?: string[];
}

export interface Site {
  id: string;
  label: string;
  host: RegExp;
  /** 공고 주소에서 본문이 들어 있는 주소들을 만든다 (첫 번째부터 시도) */
  bodyUrls(url: URL, html?: string): string[];
  /** 공고 첫 페이지를 먼저 읽어야 본문 주소를 알 수 있는지 */
  needsPage?: boolean;
  /** 첫 페이지에서 바로 꺼낼 수 있으면 꺼낸다 */
  fromPage?(html: string): Partial<Posting> | null;
}

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

/** HTML을 줄 단위 글로 바꾼다. 블록 요소 경계는 줄바꿈으로 남긴다 */
export function htmlToText(html: string): string {
  let t = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|head|button|nav|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/?(p|div|li|ul|ol|tr|table|section|article|h[1-6]|dt|dd|dl|blockquote|pre)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  t = decodeEntities(t)
    .replace(/\r/g, '')
    .replace(/[ \t ​　]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i, arr) => l || (i > 0 && arr[i - 1]))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

const HEADINGS: [SectionKey | 'skip', RegExp][] = [
  ['duties', /^(주요\s*업무|담당\s*업무|업무\s*내용|주요\s*역할|하는\s*일|이런\s*일을|포지션\s*및\s*업무|모집\s*부문\s*및\s*상세\s*내용)/],
  ['requirements', /^(자격\s*요건|지원\s*자격|필수\s*(요건|사항|자격|조건)|자격\s*(사항|조건)|이런\s*분과|포지션\s*및\s*자격요건|필요\s*(스택|역량|기술|경험)|기술\s*스택|요구\s*(역량|사항))/],
  ['preferred', /^(우대\s*(사항|조건|요건|역량)?|이런\s*경험이\s*있다면)/],
  ['benefits', /^(복지|혜택|복리\s*후생|근무\s*조건|근무\s*환경)/],
  ['process', /^(채용\s*(절차|과정|전형)|전형\s*(절차|과정|방법)|합류\s*여정|지원\s*방법|접수\s*방법)/],
  ['intro', /^(회사\s*소개|기업\s*소개|팀\s*소개|우리는|about)/i],
  // 여기서 앞 구역이 끝난다 (따로 모으지 않는다)
  ['skip', /^(유의\s*사항|기타\s*사항|참고\s*사항|근무\s*(지|지역|장소)|접수\s*기간|마감\s*일|문의|회사\s*위치)/],
];

/** 머리글처럼 보이는 줄이면 어느 구역인지 돌려준다 */
function headingOf(line: string): SectionKey | 'skip' | null {
  const bare = line.replace(/^[\s\-•·ㆍ▶►■□◆◇●○※#*\[\]【】<>「」|:：0-9.)]+/u, '').replace(/[\p{Extended_Pictographic}️]/gu, '').trim();
  if (!bare || bare.length > 26) return null;
  for (const [key, re] of HEADINGS) if (re.test(bare)) return key;
  return null;
}

/** 줄 글을 머리글 기준으로 구역별로 나눈다 */
export function splitSections(text: string): Partial<Record<SectionKey, string>> {
  const out: Partial<Record<SectionKey, string[]>> = {};
  let cur: SectionKey | null = null;
  for (const line of text.split('\n')) {
    const h = headingOf(line);
    if (h === 'skip') {
      cur = null;
      continue;
    }
    if (h) {
      cur = h;
      out[cur] ??= [];
      continue;
    }
    if (cur && line.trim()) out[cur]!.push(line);
  }
  const result: Partial<Record<SectionKey, string>> = {};
  for (const [k, lines] of Object.entries(out) as [SectionKey, string[]][]) {
    const body = lines.join('\n').trim().slice(0, 4000);
    if (body.length >= 2) result[k] = body;
  }
  return result;
}

function nextData(html: string): unknown {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

const title = (html: string) => decodeEntities(html.match(/<meta property="og:title" content="([^"]*)"/)?.[1] ?? html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').trim();

export const SITES: Site[] = [
  {
    id: 'wanted',
    label: '원티드',
    host: /(^|\.)wanted\.co\.kr$/,
    bodyUrls: (u) => [u.toString()],
    // 원티드는 페이지 데이터에 주요업무, 자격요건, 우대사항이 칸별로 들어 있다
    fromPage(html) {
      const d = nextData(html) as { props?: { pageProps?: { initialData?: Record<string, unknown> } } } | null;
      const j = d?.props?.pageProps?.initialData;
      if (!j) return null;
      const s = (k: string) => (typeof j[k] === 'string' ? (j[k] as string).trim() : '');
      const sections = { intro: s('intro'), duties: s('main_tasks'), requirements: s('requirements'), preferred: s('preferred_points'), benefits: s('benefits'), process: s('hire_rounds') };
      const clean = Object.fromEntries(Object.entries(sections).filter(([, v]) => v)) as Posting['sections'];
      if (!clean.duties && !clean.requirements) return null;
      return { title: String(j.position ?? title(html)), sections: clean, text: Object.values(clean).join('\n\n') };
    },
  },
  {
    id: 'jumpit',
    label: '점핏',
    host: /^jumpit\.saramin\.co\.kr$/,
    bodyUrls: (u) => [u.toString()],
  },
  {
    id: 'saramin',
    label: '사람인',
    host: /(^|\.)saramin\.co\.kr$/,
    bodyUrls: (u) => {
      const id = u.searchParams.get('rec_idx');
      return id ? [`https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=${encodeURIComponent(id)}`] : [];
    },
  },
  {
    id: 'jobkorea',
    label: '잡코리아',
    host: /(^|\.)jobkorea\.co\.kr$/,
    bodyUrls: (u) => {
      const id = u.pathname.match(/GI_Read\/(\d+)/)?.[1];
      return id ? [`https://www.jobkorea.co.kr/Recruit/GI_Read_Comt_Ifrm?Gno=${id}`] : [];
    },
  },
  {
    id: 'incruit',
    label: '인크루트',
    host: /^job\.incruit\.com$/,
    bodyUrls: (u) => {
      const id = u.searchParams.get('job');
      return id ? [`https://job.incruit.com/s_common/jobpost/jobpostcont.asp?job=${encodeURIComponent(id)}`] : [];
    },
  },
];

export function siteOf(url: URL): Site | null {
  return SITES.find((s) => s.host.test(url.hostname)) ?? null;
}

// 공고 내용이 아닌 그림 (로고, 아이콘, 버튼, 배너, 추적용 픽셀)
const NOT_CONTENT_IMG = /(logo|icon|btn|button|banner|blank|spacer|sprite|pixel|tracking|share|sns|kakao|facebook|naver|arrow|bullet|ico_|bg_|_bg|loading|profile|watermark|emoticon|badge|sticker)/i;

/** 본문 HTML에서 공고 내용 그림을 고른다 (같은 그림은 한 번만) */
export function contentImages(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = tag.match(/\s(?:data-src|src)=["']([^"']+)["']/i)?.[1];
    if (!src || src.startsWith('data:')) continue;
    // 크기가 적힌 작은 그림(아이콘, 작은 캐릭터, 구분선)은 공고 내용이 아니다
    const w = Number(tag.match(/\swidth=["']?(\d+)/i)?.[1] ?? 0);
    const h = Number(tag.match(/\sheight=["']?(\d+)/i)?.[1] ?? 0);
    if ((w && w < 200) || (h && h < 80)) continue;
    let abs: string;
    try {
      abs = new URL(src.replace(/&amp;/g, '&'), baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https:/i.test(abs) && !/^http:/i.test(abs)) continue;
    if (NOT_CONTENT_IMG.test(abs.split('?')[0])) continue;
    if (!/\.(jpe?g|png|gif|webp)(\?|$)/i.test(abs) && !/image|img|file/i.test(abs)) continue;
    if (!out.includes(abs)) out.push(abs);
    if (out.length >= 12) break;
  }
  return out;
}

/** 본문 HTML에서 공고를 만든다 */
export function postingFromHtml(url: string, site: Site, html: string, pageTitle = '', bodyUrl = url): Posting {
  const text = htmlToText(html).slice(0, 20000);
  const imageUrls = contentImages(html, bodyUrl);
  return { url, source: site.label, title: pageTitle || title(html), sections: splitSections(text), text, images: imageUrls.length, imageUrls };
}

/** 글이 너무 짧으면 본문을 못 읽은 것 (그림으로만 올린 공고 등) */
export function isUsable(p: Posting): boolean {
  const known = Object.values(p.sections).join('').length;
  return known >= 80 || p.text.length >= 400;
}

/** 커리어센터가 쓰는 공고 원문 모양 */
export function toPostingText(p: Posting): string {
  const LABEL: Record<SectionKey, string> = { intro: '회사 소개', duties: '주요 업무', requirements: '자격요건', preferred: '우대사항', benefits: '복지와 혜택', process: '채용 절차' };
  const order: SectionKey[] = ['duties', 'requirements', 'preferred', 'intro', 'process', 'benefits'];
  const parts = order.filter((k) => p.sections[k]).map((k) => `[${LABEL[k]}]\n${p.sections[k]}`);
  return (parts.length >= 2 ? parts.join('\n\n') : p.text).slice(0, 20000);
}
