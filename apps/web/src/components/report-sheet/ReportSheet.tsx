/**
 * 리포트 공용 틀. 모의면접 결과, 지원 여정 회고처럼 "한 장짜리 결과 문서"를 같은 모양으로 보여 주고
 * 그대로 인쇄하거나 PDF로 내보낸다. 내보내기는 lib/exportReport.ts가 맡는다.
 *
 * ── 구성 ──────────────────────────────────────────
 * <ReportSheet>     표지(작은 제목, 제목, 부제, 날짜, 큰 햄스터) + 내보내기 버튼 + 섹션들 + 꼬리말
 * <ReportSection>   한 덩어리. 인쇄할 때 중간에서 잘리지 않고, pageBreak면 새 쪽에서 시작한다
 * <ReportStats>     숫자 칸 줄 (종합 점수 같은 것)
 * <ReportActions>   "PDF로 저장" "공유" 버튼만 따로 쓰고 싶을 때
 *
 * ── ReportSheet props ─────────────────────────────
 * title: string              표지 제목 (예: "토스 프로덕트 디자이너")
 * subtitle?: ReactNode       제목 아래 한 줄 (예: "모의면접 결과")
 * kicker?: string            제목 위 작은 이름표 (예: "모의면접 리포트")
 * date?: Date | string       표지 날짜. 문자열이면 ISO 날짜로 읽는다
 * hamster?: ReactNode | false  표지 캐릭터. 안 넘기면 내 햄스터(성장 단계, 장비 포함), false면 숨긴다
 * hamsterHappy?: boolean     기본 햄스터를 신나게 움직일지
 * cover?: ReactNode          표지 안, 날짜 아래에 넣을 내용 (한 줄 요약, 지킨 약속 같은 것)
 * stamp?: ReactNode          표지 햄스터 옆에 찍는 도장 (모의면접의 면접관 판정 같은 것)
 * share?: { fileName: string; text?: string }
 *                            넘기면 표지 아래에 "PDF로 저장" "공유" 버튼이 생긴다.
 *                            fileName은 확장자 없이 (예: "토스-모의면접-10월19일"), text는 PDF를 못 보낼 때 대신 보낼 글
 * coverPage?: boolean        인쇄와 PDF에서 표지를 한 쪽 통째로 쓸지 (기본 true)
 * footer?: ReactNode         맨 아래 꼬리말. 기본은 "커리어센터에서 만든 리포트예요"
 * paged?: true | { page?: number; onPage?: (i: number) => void }
 *                            한 장씩 좌우로 넘겨 본다(ReportPager.tsx). children은 <ReportPage label>들이고,
 *                            표지는 첫 장 맨 위에 들어간다. 인쇄와 PDF에서는 장을 위아래로 이어 붙인다
 * className?: string
 * children                   ReportSection들 (paged면 ReportPage들)
 *
 * ── ReportSection props ───────────────────────────
 * title?: ReactNode, eyebrow?: string, tone?: 'plain' | 'sun' | 'primary' | 'bare'
 * pageBreak?: boolean (인쇄, PDF에서 새 쪽에서 시작), className?, children
 * 'bare'는 카드 바탕 없이 내용만. 안에 카드가 여러 개 들어갈 때 쓴다. 섹션 안 바로 아래 자식 하나하나가 쪽 나눔 단위다.
 *
 * ── 화면에서만, 인쇄에서만 ─────────────────────────
 * className="rs-screen-only"  인쇄와 PDF에서 빠진다 (다시 답하기 버튼 같은 것). button, .btn은 원래 빠진다
 * className="rs-print-only"   화면에서는 안 보이고 인쇄와 PDF에만 나온다
 * <details>는 인쇄와 PDF에서 모두 펼쳐진다.
 *
 * ── 사용 예 ───────────────────────────────────────
 * import { ReportSheet, ReportSection, ReportStats } from '../components/report-sheet';
 *
 * <ReportSheet
 *   kicker="지원 여정 회고"
 *   title="토스 프로덕트 디자이너"
 *   subtitle="서류부터 최종 면접까지"
 *   date={retro.createdAt}
 *   hamsterHappy={retro.result === 'pass'}
 *   cover={<p className="muted">세 번의 면접에서 가장 많이 자란 건 답의 짜임새였어요.</p>}
 *   share={{ fileName: '토스-회고', text: '토스 지원 회고를 정리했어요.' }}
 * >
 *   <ReportStats items={[{ label: '종합', value: 82, big: true }, { label: '면접', value: 3, unit: '번' }]} />
 *   <ReportSection eyebrow="잘한 것" title="끝까지 한 가지 이야기로 밀고 갔어요">...</ReportSection>
 *   <ReportSection title="다음엔 이렇게" tone="sun" pageBreak>...</ReportSection>
 * </ReportSheet>
 */
import { FileDown, Share2 } from 'lucide-react';
import { useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Character, DEFAULT_AVATAR } from '../Character.tsx';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { saveReportPdf, shareReport } from '../../lib/exportReport.ts';
import { PageLabel, ReportPager } from './ReportPager.tsx';
import './report-sheet.css';

export type ReportShare = { fileName: string; text?: string };

export type ReportSheetProps = {
  title: string;
  subtitle?: ReactNode;
  kicker?: string;
  date?: Date | string;
  hamster?: ReactNode | false;
  hamsterHappy?: boolean;
  cover?: ReactNode;
  stamp?: ReactNode;
  share?: ReportShare;
  coverPage?: boolean;
  footer?: ReactNode;
  paged?: true | { page?: number; onPage?: (i: number) => void };
  className?: string;
  children?: ReactNode;
};

function formatDate(d: Date | string) {
  const date = typeof d === 'string' ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

function MyHamster({ happy }: { happy?: boolean }) {
  const j = useJourney();
  return <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={188} equip={j.equip} happy={happy} />;
}

export function ReportSheet({ title, subtitle, kicker, date, hamster, hamsterHappy, cover, stamp, share, coverPage = true, footer, paged, className, children }: ReportSheetProps) {
  const sheet = useRef<HTMLElement>(null);
  const head = (
    <>
      <header className={`rs-cover${coverPage ? ' rs-cover--page' : ''}`} data-rs-block data-rs-cover={coverPage ? '' : undefined}>
        <span className="rs-cover-sun" aria-hidden />
        <div className="rs-cover-text">
          {kicker && <div className="rs-kicker">{kicker}</div>}
          <h1 className="rs-title">{title}</h1>
          {subtitle && <p className="rs-subtitle">{subtitle}</p>}
          {date && <p className="rs-date">{formatDate(date)}</p>}
          {cover && <div className="rs-cover-extra">{cover}</div>}
        </div>
        {hamster !== false && <div className="rs-hamster">{hamster ?? <MyHamster happy={hamsterHappy} />}</div>}
        {stamp && <div className="rs-stamp-slot">{stamp}</div>}
      </header>
      {share && <ReportActions target={sheet} share={share} title={title} />}
    </>
  );
  const pager = paged === true ? {} : paged;
  return (
    <article ref={sheet} className={`report-sheet${paged ? ' rs-paged' : ''}${className ? ` ${className}` : ''}`} data-rs-sheet>
      {pager ? (
        <div className="rs-body">
          <ReportPager cover={head} page={pager.page} onPage={pager.onPage}>
            {children}
          </ReportPager>
        </div>
      ) : (
        <>
          {head}
          <div className="rs-body">{children}</div>
        </>
      )}
      <footer className="rs-footer" data-rs-block>
        {footer ?? '커리어센터에서 만든 리포트예요'}
      </footer>
    </article>
  );
}

export function ReportSection({ title, eyebrow, tone = 'plain', pageBreak, className, children }: { title?: ReactNode; eyebrow?: string; tone?: 'plain' | 'sun' | 'primary' | 'bare'; pageBreak?: boolean; className?: string; children?: ReactNode }) {
  // 위 막대의 장 이름과 같은 말은 화면에서 감춘다 (PDF와 인쇄에는 막대가 없어서 남긴다)
  const page = useContext(PageLabel);
  const same = (t: ReactNode) => (page && typeof t === 'string' && t.trim() === page ? ' rs-same-as-page' : '');
  return (
    <section className={`rs-section rs-tone-${tone}${className ? ` ${className}` : ''}`} data-rs-block data-rs-break={pageBreak ? '' : undefined}>
      {(eyebrow || title) && (
        <div className="rs-section-head">
          {eyebrow && <div className={`rs-eyebrow${same(eyebrow)}`}>{eyebrow}</div>}
          {/* 안쪽 span: 여러 줄 제목에 형광펜 같은 줄 단위 꾸밈을 얹을 수 있게 */}
          {title && (
            <h2 className={`rs-section-title${same(title)}`}>
              <span>{title}</span>
            </h2>
          )}
        </div>
      )}
      <div className="rs-section-body">{children}</div>
    </section>
  );
}

export type ReportStat = { label: string; value: ReactNode; unit?: string; big?: boolean };

export function ReportStats({ items }: { items: ReportStat[] }) {
  return (
    <div className="rs-stats" data-rs-block>
      {items.map((s) => (
        <div key={s.label} className={`rs-stat${s.big ? ' rs-stat--big' : ''}`}>
          <span>{s.label}</span>
          <strong>
            {s.value}
            {s.unit && <small>{s.unit}</small>}
          </strong>
        </div>
      ))}
    </div>
  );
}

/** "PDF로 저장" "공유" 버튼. target은 내보낼 ReportSheet(또는 아무 요소)의 ref */
export function ReportActions({ target, share, title }: { target: RefObject<HTMLElement | null>; share: ReportShare; title: string }) {
  const [busy, setBusy] = useState<'pdf' | 'share' | null>(null);
  const run = async (kind: 'pdf' | 'share') => {
    const el = target.current;
    if (!el || busy) return;
    setBusy(kind);
    try {
      const opts = { fileName: share.fileName, title, text: share.text };
      const r = kind === 'pdf' ? await saveReportPdf(el, opts) : await shareReport(el, opts);
      if (r === 'downloaded') toast('PDF를 내려받았어요', '다운로드 폴더에서 열어 볼 수 있어요');
      else if (r === 'copied') toast('리포트 내용을 복사했어요', '메신저에 붙여 넣어 보내 보세요');
      else if (r === 'failed') toast('리포트를 내보내지 못했어요', '잠시 뒤에 다시 해 주세요');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="rs-actions rs-screen-only">
      <button className="btn btn--sm" onClick={() => run('pdf')} disabled={!!busy}>
        <FileDown size={16} /> {busy === 'pdf' ? 'PDF 만드는 중' : 'PDF로 저장'}
      </button>
      <button className="btn btn--sm" onClick={() => run('share')} disabled={!!busy}>
        <Share2 size={16} /> {busy === 'share' ? '준비하는 중' : '공유'}
      </button>
    </div>
  );
}
