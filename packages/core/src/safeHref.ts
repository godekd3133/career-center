/**
 * 바깥에서 온 주소(공고, 회사 정보, AI가 찾은 출처, 백업 파일이나 동기화로 들어온 값)를 링크에 넣기 전에 확인한다.
 * http, https 주소가 아니면 undefined를 돌려줘서 링크가 걸리지 않게 한다.
 * "javascript:..." 같은 주소가 href에 들어가면 누르는 순간 앱 안에서 코드가 돌아, 기기에 저장한 이력서와 동기화 코드를 읽어 갈 수 있다.
 * (React 18은 이런 주소를 막지 않는다)
 */
export function safeHref(url: string | null | undefined): string | undefined {
  if (typeof url !== 'string') return undefined;
  const t = url.trim();
  return /^https?:\/\/[^\s/]/i.test(t) ? t : undefined;
}
