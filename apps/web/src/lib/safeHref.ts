/**
 * AI나 공고, 사용자가 적은 주소를 링크로 걸기 전에 거른다.
 * http, https 주소만 링크로 걸고, javascript: 같은 다른 주소는 null을 돌려줘서 글자로만 보여 준다.
 */
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const raw = url.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
