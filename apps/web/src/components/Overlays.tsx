import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { confetti, type ToastMsg } from '../lib/celebrate.ts';
import { useJourney } from '../lib/journey.ts';
import { avatarSrc, Character, DEFAULT_AVATAR, STAGE_NAMES } from './Character.tsx';

/** 햄스터가 알려 주는 짧은 소식 */
export function Toaster() {
  const j = useJourney();
  const look = (j.avatar ?? DEFAULT_AVATAR).look;
  const [items, setItems] = useState<(ToastMsg & { out?: boolean })[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<ToastMsg>).detail;
      setItems((list) => [...list.slice(-2), t]);
      window.setTimeout(() => setItems((list) => list.map((x) => (x.id === t.id ? { ...x, out: true } : x))), 2600);
      window.setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), 2950);
    };
    window.addEventListener('cc-toast', on);
    return () => window.removeEventListener('cc-toast', on);
  }, []);
  return createPortal(
    <div className="toaster" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.out ? 'out' : ''}`}>
          <img src={avatarSrc(look, j.level.stage)} alt="" />
          <span>
            {t.text}
            {t.sub && <span className="toast-sub">{t.sub}</span>}
          </span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

// 축하 창은 한 번에 하나만 띄운다. 레벨업 창을 닫으면 잠깐 쉬었다가 다음 창(선물)을 띄운다
let quietUntil = 0;
const QUIET_EVENT = 'cc-celebrate-quiet';
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** 지금 다른 축하 창(선물 등)을 띄워도 되는지. 레벨업 창이 떠 있거나 막 닫혔으면 false */
export function useCelebrationFree(): boolean {
  const j = useJourney();
  const last = (j.avatar ?? DEFAULT_AVATAR).lastStage;
  const levelUpPending = last !== undefined && j.level.stage > last;
  const [, tick] = useState(0);
  const wait = quietUntil - Date.now();
  useEffect(() => {
    const on = () => tick((n) => n + 1);
    window.addEventListener(QUIET_EVENT, on);
    const t = wait > 0 ? window.setTimeout(on, wait + 20) : 0;
    return () => {
      window.removeEventListener(QUIET_EVENT, on);
      window.clearTimeout(t);
    };
  }, [wait > 0, levelUpPending]);
  return !levelUpPending && wait <= 0;
}

/** 햄스터가 다음 성장 단계로 자라면 한 번 크게 축하한다 */
export function LevelUp() {
  const j = useJourney();
  const avatar = j.avatar ?? DEFAULT_AVATAR;
  const stage = j.level.stage;
  const [show, setShow] = useState(false);
  const fired = useRef(false);
  const last = avatar.lastStage;

  useEffect(() => {
    // 처음 쓰는 사람은 지금 단계를 기준으로 기록만 한다
    if (last === undefined) {
      j.setAvatar({ ...avatar, lastStage: stage });
      return;
    }
    if (stage > last && !fired.current) {
      fired.current = true;
      setShow(true);
      confetti(110);
    }
  }, [stage, last]);

  if (!show) return null;
  const close = () => {
    setShow(false);
    fired.current = false;
    // 움직임 줄이기를 켠 사람에게는 짧게만 쉰다
    quietUntil = Date.now() + (reducedMotion() ? 500 : 1800);
    window.dispatchEvent(new Event(QUIET_EVENT));
    j.setAvatar({ ...avatar, lastStage: stage });
  };
  return createPortal(
    <div className="levelup-backdrop" role="dialog" aria-modal="true" aria-label="햄스터가 자랐어요">
      <div className="levelup">
        <span className="eyebrow">새로운 모습</span>
        <h2>{STAGE_NAMES[stage]}가 되었어요!</h2>
        <p className="muted">준비한 만큼 햄스터도 자랐어요. 옷차림이 바뀌었어요.</p>
        <div className="lv-hamster">
          <Character avatar={avatar} stage={stage} size={220} happy equip={j.equip} />
        </div>
        <button className="btn btn--primary btn--lg" onClick={close}>
          계속하기
        </button>
      </div>
    </div>,
    document.body,
  );
}
