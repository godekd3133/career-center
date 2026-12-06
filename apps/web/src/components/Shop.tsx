import { useState } from 'react';
import { CalendarClock, ChevronDown, Lock } from 'lucide-react';
import { SEASON_LABEL, SEED_RULES, withJosa, seasonDaysLeft, seasonOf, SHOP_ITEMS, SLOT_LABEL, type Season, type ShopItem } from '@cc/core';
import { assetImg, bgSrc, itemSrc } from './Character.tsx';
import { confetti, toast } from '../lib/celebrate.ts';
import type { useJourney } from '../lib/journey.ts';
import '../shop.css';

/** 해바라기씨 그림 (이모지 대신 직접 그린 선 그림) */
export function SeedIcon({ size = 18 }: { size?: number }) {
  return (
    <svg className="seed-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2.5C16.4 6 18 10.6 18 14.2 18 18.4 15.3 21.5 12 21.5S6 18.4 6 14.2C6 10.6 7.6 6 12 2.5Z" fill="#3b3442" stroke="#1f2a44" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 5.5V19M9.2 9.5c.4 3.4.4 6.4-.2 9M14.8 9.5c-.4 3.4-.4 6.4.2 9" fill="none" stroke="#f3ead6" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const SEASON_ORDER: Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** 다음에 그 시즌이 오기까지 */
const comesBack = (s: Season, now: Season) => {
  const gap = (SEASON_ORDER.indexOf(s) - SEASON_ORDER.indexOf(now) + 4) % 4;
  return gap === 1 ? `다음 시즌인 ${SEASON_LABEL[s]}에 돌아와요` : `${SEASON_LABEL[s]}에 돌아와요`;
};

type J = ReturnType<typeof useJourney>;

/**
 * 상점: 연습하며 모은 해바라기씨로 꾸미기 아이템을 산다. 결제는 없다.
 * 아이템을 누르면 위 무대의 햄스터가 먼저 입어 보고(onTry), 아래 막대에서 산다.
 */
export function Shop({ j, trying, onTry }: { j: J; trying: string | null; onTry: (id: string | null) => void }) {
  const [howOpen, setHowOpen] = useState(false);
  const season = seasonOf();
  const left = seasonDaysLeft();
  const have = new Set(j.unlocked.map((w) => w.id));
  const always = SHOP_ITEMS.filter((s) => !s.season);
  const limited = SHOP_ITEMS.filter((s) => s.season === season);
  const later = SEASON_ORDER.filter((s) => s !== season).flatMap((s) => SHOP_ITEMS.filter((i) => i.season === s));
  const picked = SHOP_ITEMS.find((s) => s.id === trying) ?? null;
  const pickedOwned = picked ? have.has(picked.id) : false;
  const pickedOnSale = picked ? !picked.season || picked.season === season : false;
  const short = picked ? Math.max(0, picked.price - j.seeds) : 0;

  const buy = () => {
    if (!picked) return;
    const r = j.buy(picked.id);
    if (r.ok) {
      confetti(60);
      toast(`${withJosa(picked.name, '을', '를')} 샀어요`, picked.story);
      onTry(null);
    } else if (r.reason === 'seeds') toast('해바라기씨가 모자라요', `${short}개만 더 모으면 살 수 있어요`);
  };
  const wear = () => {
    if (!picked) return;
    const a = j.avatar ?? { look: 'a' };
    j.setAvatar({ ...a, equip: { ...j.equip, [picked.slot]: picked.id } });
    toast(`${withJosa(picked.name, '을', '를')} ${picked.slot === 'bg' ? '깔았어요' : '입었어요'}`);
    onTry(null);
  };

  const card = (s: ShopItem, locked = false) => {
    const owned = have.has(s.id);
    return (
      <button key={s.id} className={`shop-item ${trying === s.id ? 'on' : ''} ${owned ? 'owned' : ''} ${locked ? 'later' : ''}`} onClick={() => onTry(trying === s.id ? null : s.id)} aria-pressed={trying === s.id}>
        <span className={`item-img ${s.slot === 'bg' ? 'item-bg' : ''}`}>
          <img {...assetImg(s.slot === 'bg' ? bgSrc(s.id) : itemSrc(s.id), 72)} alt="" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
          {locked && !owned && <Lock size={18} className="item-lock" />}
        </span>
        <strong className="small">{s.name}</strong>
        <span className="shop-price">
          {owned ? (
            <span className="shop-have">갖고 있어요</span>
          ) : (
            <>
              <SeedIcon size={15} /> {s.price}
            </>
          )}
        </span>
        <span className="shop-slot">{SLOT_LABEL[s.slot]}</span>
      </button>
    );
  };

  return (
    <div className="shop">
      <div className="seed-wallet">
        <div className="seed-wallet-main">
          <span className="seed-wallet-icon">
            <SeedIcon size={30} />
          </span>
          <div>
            <span className="small muted">내 해바라기씨</span>
            <strong className="seed-count">{j.seeds.toLocaleString('ko-KR')}개</strong>
          </div>
        </div>
        <button className="link-btn small" onClick={() => setHowOpen(!howOpen)} aria-expanded={howOpen}>
          모으는 법 <ChevronDown size={14} className={howOpen ? 'flip' : ''} />
        </button>
        {howOpen && (
          <ul className="seed-how small">
            <li><span>경험 카드 한 장</span><b>{SEED_RULES.card}개</b></li>
            <li><span>목표 회사 하나</span><b>{SEED_RULES.goal}개</b></li>
            <li><span>모의면접 한 번</span><b>{SEED_RULES.interview}개</b></li>
            <li><span>답한 질문 하나마다</span><b>{SEED_RULES.answer}개</b></li>
            <li><span>준비 과제 끝내기</span><b>{SEED_RULES.quest}개</b></li>
            <li><span>토론 면접 한 번</span><b>{SEED_RULES.debate}개</b></li>
            <li><span>실제 면접 복기</span><b>{SEED_RULES.debrief}개</b></li>
          </ul>
        )}
      </div>

      <section className={`shop-season shop-season--${season}`}>
        <div className="shop-season-head">
          <div>
            <span className="eyebrow">{SEASON_LABEL[season]} 한정</span>
            <h3>{SEASON_LABEL[season]}에만 살 수 있어요</h3>
          </div>
          <span className="shop-left small">
            <CalendarClock size={15} /> {left}일 남았어요
          </span>
        </div>
        <div className="shop-grid">{limited.map((s) => card(s))}</div>
      </section>

      <h3>언제나 살 수 있어요</h3>
      <div className="shop-grid">{always.map((s) => card(s))}</div>

      <h3>다른 시즌 아이템</h3>
      <p className="muted small">그 시즌이 오면 살 수 있어요. 한 번 사 두면 시즌이 지나도 계속 입어요.</p>
      <div className="shop-grid">{later.map((s) => card(s, true))}</div>

      {picked && (
        <div className="shop-bar" role="region" aria-label={`${picked.name} 사기`}>
          <div className="shop-bar-text">
            <strong>{picked.name}</strong>
            <span className="small muted">
              {pickedOwned ? '갖고 있는 아이템이에요' : !pickedOnSale ? comesBack(picked.season!, season) : short > 0 ? `${short}개 더 모으면 살 수 있어요` : `해바라기씨 ${picked.price}개로 살 수 있어요`}
            </span>
          </div>
          {pickedOwned ? (
            <button className="btn btn--primary" onClick={wear}>
              입기
            </button>
          ) : (
            <button className="btn btn--primary" onClick={buy} disabled={!pickedOnSale || short > 0}>
              <SeedIcon size={16} /> {picked.price}개로 사기
            </button>
          )}
        </div>
      )}
    </div>
  );
}
