import { ArrowLeft, ChevronRight } from 'lucide-react';
import { assetImg } from './Character.tsx';
import type { ReactNode } from 'react';
import '../menuList.css';

export type MenuRow = {
  key: string;
  title: string;
  /** 제목 아래 한 줄. 내 기록을 짚는 말이면 좋다 */
  sub?: ReactNode;
  /** 오른쪽 끝에 짧게 (숫자, 켜짐, 꺼짐) */
  value?: ReactNode;
  /** 왼쪽 그림: 아이템 스티커 이미지 주소나 아이콘 */
  sticker?: string;
  icon?: ReactNode;
  href?: string;
  onClick?: () => void;
  /** 눈에 띄게 보라색으로 */
  accent?: boolean;
};

/**
 * 한 묶음의 메뉴 줄. 카드를 여러 장 늘어놓는 대신 한 장 안에 줄로 모아서,
 * 한 화면에 정보가 몰려 보이지 않게 한다. 자세한 내용은 눌러서 들어간 화면에서 본다
 */
export function MenuList({ title, rows, note }: { title?: string; rows: MenuRow[]; note?: ReactNode }) {
  const shown = rows.filter(Boolean);
  if (!shown.length) return null;
  return (
    <section className="menu-group">
      {title && <h2 className="menu-group-title">{title}</h2>}
      <div className="menu-list">
        {shown.map((r) => {
          const inner = (
            <>
              {r.sticker ? (
                <img className="menu-pic" {...assetImg(r.sticker, 36)} alt="" aria-hidden loading="lazy" decoding="async" />
              ) : r.icon ? (
                <span className="menu-icon" aria-hidden>
                  {r.icon}
                </span>
              ) : null}
              <span className="menu-text">
                <strong>{r.title}</strong>
                {r.sub && <span className="menu-sub">{r.sub}</span>}
              </span>
              {r.value !== undefined && r.value !== null && <span className="menu-value">{r.value}</span>}
              <ChevronRight className="menu-chev" size={18} aria-hidden />
            </>
          );
          const cls = `menu-row ${r.accent ? 'menu-row--accent' : ''}`;
          return r.href ? (
            <a key={r.key} className={cls} href={r.href}>
              {inner}
            </a>
          ) : (
            <button key={r.key} type="button" className={cls} onClick={r.onClick}>
              {inner}
            </button>
          );
        })}
      </div>
      {note && <p className="menu-note muted small">{note}</p>}
    </section>
  );
}

/** 하위 화면 맨 위: 돌아가기와 큰 제목, 한 줄 설명 */
export function SubHead({ back, backLabel, title, lead }: { back: string; backLabel: string; title: string; lead?: ReactNode }) {
  return (
    <>
      <a href={back} className="back small">
        <ArrowLeft size={16} /> {backLabel}
      </a>
      <h1>{title}</h1>
      {lead && <p className="lead sub-lead">{lead}</p>}
    </>
  );
}
