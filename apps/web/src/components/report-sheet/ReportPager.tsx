/**
 * 리포트를 한 장씩 좌우로 넘겨 보는 틀. ReportSheet에 paged를 넘기면 쓴다.
 *
 * - 장은 <ReportPage label="면접관 판정">…</ReportPage>. 빈 값(false, null)은 건너뛴다
 * - 폰은 밀어서(가로 스크롤 스냅), 웹은 화살표 버튼과 키보드 좌우 키로 넘긴다
 * - 맨 위에는 장 수만큼 나뉜 진행 막대와 지금 장 이름이 붙어 다닌다. 칸을 누르면 그 장으로 간다
 * - 장마다 높이가 달라서, 틀 높이를 지금 장 높이에 맞춰 부드럽게 늘리고 줄인다
 * - 인쇄와 PDF(.rs-capture, #rs-print-root)에서는 장을 위아래로 이어 붙인다 (report-pager.css)
 */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Children, createContext, isValidElement, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import './report-pager.css';

/** 지금 장 이름. 위 막대에 이미 적힌 이름을 장 안 소제목으로 한 번 더 쓰지 않게 ReportSection이 읽는다 */
export const PageLabel = createContext<string | null>(null);

export type ReportPageProps = { label: string; pageBreak?: boolean; screenOnly?: boolean; children?: ReactNode };

/** 리포트 한 장. 실제로 그리는 건 ReportPager가 한다 */
export function ReportPage(_: ReportPageProps): null {
  return null;
}

export function ReportPager({ cover, page, onPage, children }: { cover?: ReactNode; page?: number; onPage?: (i: number) => void; children: ReactNode }) {
  const pages = Children.toArray(children).filter((c): c is ReactElement<ReportPageProps> => isValidElement(c) && c.type === ReportPage);
  const n = pages.length;
  const [own, setOwn] = useState(0);
  const idx = Math.min(Math.max(page ?? own, 0), Math.max(n - 1, 0));
  const setIdx = useCallback((i: number) => (onPage ? onPage(i) : setOwn(i)), [onPage]);
  const track = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  // 밀어서 넘기는 중에는 스크롤 위치가 장을 정하고, 버튼으로 넘길 때는 장이 스크롤 위치를 정한다
  const settling = useRef(false);

  // 틀 높이 = 지금 장 높이. 장 안이 펼쳐지거나 접히면 따라간다
  useLayoutEffect(() => {
    const el = track.current?.children[idx] as HTMLElement | undefined;
    if (!el) return;
    const fit = () => setHeight(el.offsetHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [idx, n]);

  // 장이 바뀌면 그 장 맨 위가 보이게. 진행 막대는 위에 붙어 있으니 그 아래로
  const toTop = () => {
    const r = root.current?.getBoundingClientRect();
    if (!r) return;
    const top = parseFloat(getComputedStyle(nav.current!).top) || 0;
    if (r.top < top - 4) window.scrollBy({ top: r.top - top, behavior: 'smooth' });
  };

  // 장 번호가 바뀌면 가로 스크롤을 그 장으로 (밀어서 바뀐 거면 이미 와 있다)
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    const want = idx * t.clientWidth;
    if (Math.abs(t.scrollLeft - want) > 2) {
      settling.current = true;
      t.scrollTo({ left: want, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    toTop();
  }, [idx]);

  // 밀어서 넘기기: 스크롤이 멈추면 가장 가까운 장으로
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    let timer = 0;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const i = Math.round(t.scrollLeft / t.clientWidth);
        if (settling.current) {
          settling.current = false;
          return;
        }
        if (i !== idx) setIdx(i);
      }, 90);
    };
    t.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      t.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
    };
  }, [idx, setIdx]);

  // 창 폭이 바뀌면 지금 장에 다시 맞춘다
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    const ro = new ResizeObserver(() => (t.scrollLeft = idx * t.clientWidth));
    ro.observe(t);
    return () => ro.disconnect();
  }, [idx]);

  // 진행 막대는 앱 위 머리줄 바로 아래에 붙는다. 머리줄 높이는 시연 띠나 안전 영역에 따라 달라서 재서 쓴다
  useEffect(() => {
    const fit = () => {
      const bar = document.querySelector('.topbar');
      const b = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
      nav.current?.style.setProperty('--rs-pager-top', `${Math.round(b)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  // 키보드 좌우 키. 글을 쓰는 중이거나 창이 떠 있으면 건드리지 않는다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      if (e.key === 'ArrowRight' && idx < n - 1) setIdx(idx + 1);
      else if (e.key === 'ArrowLeft' && idx > 0) setIdx(idx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, n, setIdx]);

  const cur = pages[idx]?.props;
  const next = pages[idx + 1]?.props;
  return (
    <div className="rs-pager" ref={root}>
      <nav className="rs-pager-nav rs-screen-only" ref={nav} aria-label="리포트 장">
        <div className="rs-pager-row">
          <button className="rs-pager-arrow" onClick={() => setIdx(idx - 1)} disabled={idx === 0} aria-label="이전 장">
            <ChevronLeft size={20} />
          </button>
          <div className="rs-pager-now" aria-live="polite">
            <strong key={idx}>{cur?.label}</strong>
            <span>
              {idx + 1}
              <i>/</i>
              {n}
            </span>
          </div>
          <button className="rs-pager-arrow" onClick={() => setIdx(idx + 1)} disabled={idx >= n - 1} aria-label="다음 장">
            <ChevronRight size={20} />
          </button>
        </div>
        <ol className="rs-pager-steps">
          {pages.map((p, i) => (
            <li key={i}>
              <button className={i === idx ? 'is-now' : i < idx ? 'is-seen' : ''} onClick={() => setIdx(i)} aria-label={`${i + 1}. ${p.props.label}`} aria-current={i === idx ? 'step' : undefined}>
                <span />
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className="rs-pager-track" ref={track} style={{ height }}>
        {pages.map((p, i) => (
          <section
            key={p.key ?? i}
            className={`rs-page${i === idx ? ' is-now' : ''}${p.props.screenOnly ? ' rs-screen-only' : ''}`}
            aria-label={p.props.label}
            aria-hidden={i === idx ? undefined : true}
            // 보이지 않는 장으로는 탭 이동이 들어가지 않게
            {...(i === idx ? {} : { inert: '' })}
            data-rs-break={p.props.pageBreak ? '' : undefined}
          >
            {i === 0 && cover}
            <PageLabel.Provider value={p.props.label}>{p.props.children}</PageLabel.Provider>
          </section>
        ))}
      </div>
      {next && (
        <div className="rs-pager-foot rs-screen-only">
          <button className="rs-pager-next" onClick={() => setIdx(idx + 1)}>
            <span>
              <small>다음</small>
              <strong>{next.label}</strong>
            </span>
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
