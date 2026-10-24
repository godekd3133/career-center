import { Heart, Sparkle } from 'lucide-react';
import { useState } from 'react';
import type { Avatar } from '../lib/store.ts';

/** 내 캐릭터 햄스터. 털 색 6가지 중에서 고른다. 이미지는 scripts/gen-assets.mjs(이미지 생성 도구)로 만든다 */
export const LOOKS = [
  { id: 'a', label: '골든' },
  { id: 'b', label: '눈송이' },
  { id: 'c', label: '회색' },
  { id: 'd', label: '바둑이' },
  { id: 'e', label: '크림' },
  { id: 'f', label: '초코' },
] as const;

export const DEFAULT_AVATAR: Avatar = { look: 'a' };

export const STAGE_NAMES = ['준비 시작', '경험 탐험가', '면접 도전자', '준비된 지원자', '합격 준비 완료'];

export function avatarSrc(look: string, stage: number) {
  return `/assets/avatar/${look}-${Math.max(0, Math.min(4, stage))}.png`;
}

/**
 * 내 캐릭터(햄스터). 성장 단계(stage)에 따라 옷차림과 표정이 바뀐다.
 * 평소엔 숨 쉬듯 살랑이고, 누르면 폴짝 뛰며 하트가 오른다. happy면 가끔 신나서 뛴다.
 * 해당 단계 이미지가 없으면 첫 단계 이미지로 대신한다.
 */
export function Character({ avatar, stage, size = 160, happy = false, still = false }: { avatar: Avatar; stage: number; size?: number; happy?: boolean; still?: boolean }) {
  const look = avatar.look ?? 'a';
  const [hop, setHop] = useState(0);
  const poke = () => setHop((n) => n + 1);
  return (
    <span className={`char-wrap ${still ? 'still' : ''} ${happy ? 'happy' : ''}`} style={{ width: Math.round(size * 0.72), height: size }} onClick={still ? undefined : poke}>
      <span className="char-shadow" />
      <span key={hop} className={`char-body ${hop ? 'hop' : ''}`}>
        <img
          className="character"
          src={avatarSrc(look, stage)}
          alt={`내 캐릭터, ${STAGE_NAMES[stage] ?? ''}`}
          draggable={false}
          onError={(e) => {
            const fallback = avatarSrc(look, 0);
            if (!e.currentTarget.src.endsWith(fallback)) e.currentTarget.src = fallback;
          }}
        />
      </span>
      {hop > 0 && (
        <span key={`h${hop}`} className="hearts" aria-hidden>
          <i><Heart size={18} fill="currentColor" /></i>
          <i><Heart size={24} fill="currentColor" /></i>
          <i><Heart size={18} fill="currentColor" /></i>
        </span>
      )}
      {happy && (
        <span className="sparkles" aria-hidden>
          <i><Sparkle size={16} fill="currentColor" /></i>
          <i><Sparkle size={22} fill="currentColor" /></i>
          <i><Sparkle size={14} fill="currentColor" /></i>
        </span>
      )}
    </span>
  );
}

export function Coach({ pose = 'wave', size = 72 }: { pose?: 'wave' | 'think' | 'cheer' | 'note'; size?: number }) {
  return (
    <img
      className="coach"
      src={`/assets/coach/${pose}.png`}
      alt=""
      width={size}
      height={size}
      aria-hidden
      onError={(e) => {
        e.currentTarget.style.visibility = 'hidden';
      }}
    />
  );
}
