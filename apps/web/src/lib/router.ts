import { useEffect, useState } from 'react';

/** 해시 라우터: 정적 호스팅·PWA·앱 래퍼(WebView) 어디서나 같은 주소 체계를 쓰기 위해 */
export function useRoute(): string[] {
  const parse = () => (window.location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => {
      setRoute(parse());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export const go = (path: string) => {
  window.location.hash = `/${path}`;
};
