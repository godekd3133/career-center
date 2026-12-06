import { Heart, Music2, Sparkle, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Avatar } from '../lib/store.ts';
// 상점 아이템을 입힐 자리도 여기 있어서 캐릭터와 함께 불러온다
import '../shop.css';

/** 내 캐릭터 햄스터. 털 색 6가지 중에서 고른다. 이미지는 scripts/gen-assets.mjs(Codex 이미지 생성)로 만든다 */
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

export function itemSrc(id: string) {
  return `${import.meta.env.BASE_URL}assets/item/${id}.webp`;
}

export function bgSrc(id: string) {
  return `${import.meta.env.BASE_URL}assets/bg/${id}.webp`;
}

/** 미리 곱게 줄여 둔 작은 판의 가로 폭과 원본 폭 (scripts/asset-sizes.mjs WIDTHS와 같다) */
const ASSET_WIDTHS: Record<string, { full: number; small: number[] }> = {
  avatar: { full: 341, small: [86, 171] },
  item: { full: 384, small: [96, 192] },
  coach: { full: 171, small: [86] },
};

/**
 * 그림의 srcSet. 화면에 보이는 크기(sizes)를 함께 주면 브라우저가 그 크기에 맞는 판을 고른다.
 * 원본을 4배 넘게 줄여 그리면 움직이는 햄스터의 테두리가 깨져 보여서 작은 판을 쓴다
 */
export function assetSrcSet(src: string): string | undefined {
  const m = /assets\/(avatar|item|coach)\/[^/.]+\.webp$/.exec(src);
  if (!m) return undefined;
  const w = ASSET_WIDTHS[m[1]!]!;
  return [...w.small.map((x) => `${src.replace(/\.webp$/, `.w${x}.webp`)} ${x}w`), `${src} ${w.full}w`].join(', ');
}

/** img에 넣을 src, srcSet, sizes. width는 화면에 보이는 가로 폭(px) */
export function assetImg(src: string, width: number) {
  return { src, srcSet: assetSrcSet(src), sizes: `${Math.max(1, Math.round(width))}px` };
}

export function avatarSrc(look: string, stage: number) {
  return `${import.meta.env.BASE_URL}assets/avatar/${look}-${Math.max(0, Math.min(4, stage))}.webp`;
}

/** 가만히 있을 때 가끔 하는 동작 */
const IDLE_ACTS = ['wiggle', 'peekL', 'peekR', 'squish', 'nod', 'twirl', 'stretch', 'bounce'] as const;
const HAPPY_ACTS = ['dance', 'bounce', 'twirl', 'dance'] as const;
/** 누르면 하는 반응과 함께 떠오르는 것 */
const TAP_ACTS = [
  { act: 'hop', fx: 'hearts' },
  { act: 'spin', fx: 'stars' },
  { act: 'squish', fx: 'notes' },
  { act: 'wiggle', fx: 'hearts' },
  { act: 'dance', fx: 'notes' },
] as const;
const ACT_MS: Record<string, number> = { wiggle: 800, peekL: 1700, peekR: 1700, squish: 800, nod: 900, twirl: 950, stretch: 1400, bounce: 900, dance: 1700, hop: 750, spin: 850, dizzy: 1800, startle: 550 };
type Fx = 'hearts' | 'stars' | 'notes' | 'dizzy';
const DOZE_AFTER_MS = 40000;

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pick = <T,>(list: readonly T[], not?: T) => {
  const pool = list.filter((x) => x !== not);
  return pool[Math.floor(Math.random() * pool.length)];
};

/**
 * 내 캐릭터(햄스터). 성장 단계(stage)에 따라 옷차림과 표정이 바뀐다.
 * - 평소엔 숨 쉬듯 살랑이고, 몇 초마다 기지개, 두리번, 꼼지락 같은 동작을 하나씩 한다. happy면 신나게 춤춘다.
 * - 마우스나 손가락 쪽으로 몸을 살짝 기울인다.
 * - 누를 때마다 다른 반응(폴짝, 빙글, 찌부, 춤)을 하고, 여러 번 빠르게 누르면 어지러워한다.
 * - 한동안 아무것도 안 하면 꾸벅꾸벅 졸다가, 누르면 화들짝 깬다.
 * 해당 단계 이미지가 없으면 첫 단계 이미지로 대신한다.
 */
export function Character({ avatar, stage, size = 160, happy = false, still = false, equip }: { avatar: Avatar; stage: number; size?: number; happy?: boolean; still?: boolean; equip?: Avatar['equip'] }) {
  const look = avatar.look ?? 'a';
  const [act, setAct] = useState<{ name: string; n: number }>({ name: '', n: 0 });
  const [fx, setFx] = useState<{ kind: Fx; n: number } | null>(null);
  const [doze, setDoze] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const busyUntil = useRef(0);
  const lastTouch = useRef(Date.now());
  const taps = useRef<number[]>([]);
  const tapTurn = useRef(Math.floor(Math.random() * TAP_ACTS.length));

  const play = (name: string, effect?: Fx) => {
    busyUntil.current = Date.now() + (ACT_MS[name] ?? 900);
    setAct((a) => ({ name, n: a.n + 1 }));
    if (effect) setFx((f) => ({ kind: effect, n: (f?.n ?? 0) + 1 }));
  };

  // 가만히 있을 때: 몇 초마다 동작 하나, 오래 두면 졸기
  useEffect(() => {
    if (still || reduceMotion()) return;
    let timer = 0;
    const loop = () => {
      timer = window.setTimeout(loop, 3800 + Math.random() * 4200);
      if (document.hidden || Date.now() < busyUntil.current) return;
      if (!happy && Date.now() - lastTouch.current > DOZE_AFTER_MS) return setDoze(true);
      setAct((a) => {
        const name = happy ? pick(HAPPY_ACTS, a.name as never) : pick(IDLE_ACTS, a.name as never);
        busyUntil.current = Date.now() + (ACT_MS[name] ?? 900);
        return { name, n: a.n + 1 };
      });
    };
    timer = window.setTimeout(loop, 1800 + Math.random() * 2000);
    return () => window.clearTimeout(timer);
  }, [still, happy]);

  // 포인터 쪽으로 몸 기울이기
  useEffect(() => {
    if (still || reduceMotion()) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = wrap.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / Math.max(240, window.innerWidth / 2);
        el.style.setProperty('--lean', Math.max(-1, Math.min(1, dx)).toFixed(3));
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, [still]);

  const poke = () => {
    lastTouch.current = Date.now();
    if (doze) {
      setDoze(false);
      return play('startle', 'stars');
    }
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 1400), now];
    if (taps.current.length >= 4) {
      taps.current = [];
      return play('dizzy', 'dizzy');
    }
    const r = TAP_ACTS[tapTurn.current++ % TAP_ACTS.length];
    play(r.act, r.fx);
  };

  return (
    <span
      ref={wrap}
      className={`char-wrap ${still ? 'still' : ''} ${happy ? 'happy' : ''} ${doze ? 'doze' : ''}`}
      style={{ width: Math.round(size * 0.72), height: size }}
      onClick={still ? undefined : poke}
      onPointerEnter={() => (lastTouch.current = Date.now())}
    >
      <span className="char-shadow" />
      <span className="char-body">
        <span className="char-look">
          <span key={act.n} className={`char-act ${act.name ? `act-${act.name}` : ''}`}>
            <img
              className="character"
              {...assetImg(avatarSrc(look, stage), size * 0.72)}
              alt={`내 캐릭터, ${STAGE_NAMES[stage] ?? ''}`}
              draggable={false}
              onError={(e) => {
                const fallback = avatarSrc(look, 0);
                if (e.currentTarget.src.endsWith(fallback)) return;
                e.currentTarget.srcset = '';
                e.currentTarget.src = fallback;
              }}
            />
            {(['hat', 'eyes', 'neck', 'pin', 'hand'] as const).map((slot) => {
              const id = (equip ?? avatar.equip)?.[slot];
              return id ? <img key={slot} className={`wear wear-${slot} wear-${id}`} {...assetImg(itemSrc(id), size * 0.5)} alt="" draggable={false} onError={(e) => (e.currentTarget.style.display = 'none')} /> : null;
            })}
          </span>
        </span>
      </span>
      {fx && (
        <span key={`fx${fx.n}`} className={`char-fx fx-${fx.kind}`} aria-hidden>
          {fx.kind === 'hearts' && [18, 26, 18].map((s, i) => <i key={i}><Heart size={s} fill="currentColor" /></i>)}
          {fx.kind === 'notes' && [20, 16, 22].map((s, i) => <i key={i}><Music2 size={s} strokeWidth={2.6} /></i>)}
          {(fx.kind === 'stars' || fx.kind === 'dizzy') && [16, 22, 14, 18].map((s, i) => <i key={i}><Star size={s} fill="currentColor" /></i>)}
        </span>
      )}
      {doze && (
        <span className="char-zzz" aria-hidden>
          <i>z</i>
          <i>z</i>
          <i>Z</i>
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
      {...assetImg(`${import.meta.env.BASE_URL}assets/coach/${pose}.webp`, size * 0.67)}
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
