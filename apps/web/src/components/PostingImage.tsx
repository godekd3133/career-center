import { useState } from 'react';
import { isDecorImage } from '@cc/core';
import { safeHref } from '../lib/safeHref.ts';

/**
 * 공고 원문 그림 한 장.
 * - 원래 크기보다 키우지 않는다 (작은 그림을 화면 너비로 늘리면 픽셀이 보이게 뭉개진다)
 * - 받아 보니 아이콘, 작은 캐릭터 같은 장식 그림이면 숨긴다 (예전에 저장한 공고, 서버가 크기를 못 읽은 그림)
 */
export function PostingImage({ src, alt, link = false }: { src: string; alt: string; link?: boolean }) {
  const [hidden, setHidden] = useState(() => isDecorImage(src));
  if (hidden) return null;
  const img = (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={(e) => {
        const el = e.currentTarget;
        if (isDecorImage(src, { width: el.naturalWidth, height: el.naturalHeight })) setHidden(true);
      }}
      onError={() => setHidden(true)}
    />
  );
  return link && safeHref(src) ? (
    <a className="posting-img" href={safeHref(src)!} target="_blank" rel="noreferrer">
      {img}
    </a>
  ) : (
    <span className="posting-img">{img}</span>
  );
}
