import { ArrowLeft, ArrowRight, Download, FileStack, MessageSquareText, PenLine, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { addPortfolioVersion, brandPalette, caseCard, commonLayout, currentResumeInfo, docForLayout, masterGroups, masterHeadline, masterPortfolioArgs, pickPortfolioVersion, portfolioArgs, portfolioVersions, currentVersionId, removePortfolioVersion, type Experience, type Goal, type MasterPortfolioDraft, type PortfolioCase, type PortfolioConcept, type PortfolioDeck, type PortfolioDoc, type PortfolioDraft, type Profile } from '@cc/core';
import { api } from '../lib/api.ts';
import { useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { InlineWaiting } from '../components/Waiting.tsx';
import { saveResumePdf } from '../lib/resumeExport.ts';
import { toast } from '../lib/celebrate.ts';
import { isNativeApp, saveReportPdf } from '../lib/exportReport.ts';
import { logoUrl } from '../lib/company.ts';
import { CompanyMark } from '../components/Jobs.tsx';
import { ResumeSheet } from '../components/resume/ResumeSheet.tsx';
import './portfolio.css';

/** AI가 고른 회사 색으로 덱을 칠할 CSS 변수. 색이 없거나 예전에 만든 것이면 앱 색 그대로 */
/** 덱 겉 class: 회사 색이 있으면 is-brand, 장 모양(paper, solid, clean) */
function deckClass(d: PortfolioDraft | undefined): string {
  if (!d) return 'pf-deck';
  return `pf-deck pf-style-${d.design?.style ?? 'paper'}${brandStyle(d) ? ' is-brand' : ''}`;
}

function brandStyle(d: PortfolioDraft): CSSProperties | undefined {
  const p = d.design?.brand ? brandPalette(d.design.brand) : null;
  if (!p) return undefined;
  // 마름모 점과 화살표는 회사 둘째 색, 없으면 손 포트폴리오의 빨강
  return { '--pf-brand': p.brand, '--pf-brand-text': p.text, '--pf-brand-soft': p.soft, '--pf-on-brand': p.onBrand, '--pf-accent': d.design.accent || p.soft, ...(d.design.accent ? { '--pf-point': d.design.accent } : {}) } as CSSProperties;
}

/**
 * 마스터 포트폴리오 (#/me/portfolio)와 공고 맞춤 포트폴리오 (#/goal/<id>/portfolio).
 * 모양은 사용자의 최신 손 포트폴리오(신성통상 영업관리, A4 가로)를 따른다:
 * 표지("~을 맡아 본 직무 지원자, 이름입니다"와 사원증 모양 카드), 목차, 자기소개, 지원동기(맞춤본만), 경력마다 한 장, 감사합니다.
 */

function MetricBox({ c }: { c: Experience }) {
  if (!c.metric?.after) return null;
  return (
    <div className="pf-metric">
      <span className="pf-metric-label">{c.metric.label}</span>
      <span className="pf-metric-num">
        {c.metric.before && (
          <>
            <span className="pf-before">{c.metric.before}</span>
            <ArrowRight size={18} aria-label="에서" />
          </>
        )}
        <strong>{c.metric.after}</strong>
      </span>
    </div>
  );
}

async function savePdf(el: HTMLElement | null, name: string) {
  if (!el) return;
  // 회사 컨셉 덱은 iframe 안 문서를 그대로 인쇄한다 (A4 가로, 장마다 한 쪽)
  const frame = el.querySelector<HTMLIFrameElement>('iframe.pf-frame');
  if (frame) {
    for (let i = 0; i < 30 && !frame.contentDocument?.querySelector('.deck .page'); i++) await new Promise((r) => setTimeout(r, 100));
    const doc = frame.contentDocument;
    const deck = doc?.querySelector<HTMLElement>('.deck');
    if (!doc || !deck || !frame.contentWindow) return toast('PDF를 만들지 못했어요', '잠시 뒤 다시 해 주세요');
    doc.title = name;
    if (isNativeApp()) {
      const r = await saveReportPdf(deck, { fileName: name, title: name });
      if (r === 'failed') toast('PDF를 만들지 못했어요', '잠시 뒤 다시 해 주세요');
      return;
    }
    frame.contentWindow.print();
    toast('인쇄 창을 열었어요', '대상에서 "PDF로 저장"을 고르면 돼요');
    return;
  }
  const r = await saveResumePdf(el, name, name);
  if (r === 'failed') toast('PDF를 만들지 못했어요', '잠시 뒤 다시 해 주세요');
  else if (r === 'printed') toast('인쇄 창을 열었어요', '대상에서 "PDF로 저장"을 고르면 돼요');
}

/** 이력서(세로 A4) 뒤에 포트폴리오(가로 A4)를 붙여 한 PDF로 */
function saveBundle(resume: HTMLElement | null, deck: HTMLElement | null, name: string) {
  if (!resume || !deck) return;
  const wrap = document.createElement('div');
  wrap.append(resume.cloneNode(true), deck.cloneNode(true));
  return savePdf(wrap, name);
}

/** 이력서 디자인에서 고른 공통 이력서. 보이지 않게 두고 함께 뽑을 때 복제한다 */
function HiddenResume({ p }: { p: Profile }) {
  const info = currentResumeInfo(p);
  const layout = commonLayout(p, info);
  return (
    <div hidden>
      <ResumeSheet doc={docForLayout(p, layout, info)} template={layout.template} accent={layout.accent} id="pf-resume" leadNumbers={layout.leadNumbers} />
    </div>
  );
}

/** 덱 공통 값: 이름, 바닥 줄, 지원 회사와 직무, 사진과 연락처 */
interface DeckCtx {
  name: string;
  /** 바닥 줄: "이름 · 직무 지원 · 회사" */
  foot: string;
  company?: string;
  role?: string;
  url?: string;
  photo?: string;
  contacts: string[];
}

function deckCtx(p: Profile, name: string, company?: string, role?: string, url?: string): DeckCtx {
  const info = currentResumeInfo(p);
  const roleLine = role || p.desiredRoles[0] || '';
  return {
    name,
    foot: [name, roleLine && `${roleLine} 지원`, company].filter(Boolean).join(' · '),
    company,
    role: roleLine,
    url,
    photo: info.photo,
    contacts: [info.phone, info.email].map((t) => t?.trim() ?? '').filter(Boolean),
  };
}

const two = (n: number) => String(n).padStart(2, '0');

/** 오른쪽 위 쪽 표시: 회사 로고와 장 번호 */
function PageTag({ ctx, label }: { ctx: DeckCtx; label: string }) {
  return (
    <div className="pf-tag">
      {ctx.company && <CompanyMark company={ctx.company} url={ctx.url} size={40} />}
      <b>{label}</b>
    </div>
  );
}

/** 내용 장: 위에 번호와 장 이름 띠, 오른쪽에 짧은 설명, 아래 바닥 줄 */
function Page({ ctx, no, title, sub, meta, className = '', children }: { ctx: DeckCtx; no: number; title: string; sub?: string; meta?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={`pf-sheet pf-content ${className}`}>
      <div className="pf-s">
        <PageTag ctx={ctx} label={two(no)} />
        <header className="pf-hd">
          <div className="pf-lab">
            <span className="pf-lab-n">{two(no)}</span>
            <div>
              {sub && <div className="pf-lab-sub">{sub}</div>}
              <h1>{title}</h1>
            </div>
          </div>
          {meta && <div className="pf-hd-meta">{meta}</div>}
        </header>
        {children}
        <footer className="pf-ft">{ctx.foot}</footer>
      </div>
    </section>
  );
}

/** 표지 꾸밈말을 두 줄로: 가운데에 가까운 띄어쓰기에서 나눠 "본" 같은 끝말만 혼자 내려가지 않게 */
function twoLines(t: string): [string, string] {
  const words = t.trim().split(/\s+/);
  if (words.length < 3) return [t.trim(), ''];
  let best = 1;
  let bestGap = Infinity;
  for (let i = 1; i < words.length - 1; i++) {
    const gap = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (gap < bestGap) [best, bestGap] = [i, gap];
  }
  return [words.slice(0, best).join(' '), words.slice(best).join(' ')];
}

/** 문장 안의 숫자 덩어리를 굵게 (표지 꾸밈말) */
function boldNumbers(t: string) {
  return t.split(/(약?\s?[\d,.]+[%a-zA-Z가-힣]*)/).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>));
}

function Cover({ ctx, claim, kicker, orgs, school }: { ctx: DeckCtx; claim: string; kicker: string; orgs: string[]; school: string }) {
  // 예전 초안의 주장은 문장("~찾습니다")이라 그대로, 새 초안은 꾸밈말 뒤에 "직무 지원자, 이름입니다"를 붙인다
  const sentence = /[다.]$/.test(claim.trim());
  return (
    <section className="pf-sheet pf-cover">
      <div className="pf-s">
        <div className="pf-cover-left">
          {ctx.company ? <CompanyMark company={ctx.company} url={ctx.url} size={48} /> : <span />}
          <div className="pf-cover-main">
            <p className="pf-cover-kick">
              <span />
              {kicker}
            </p>
            <h1 className="pf-cover-claim">
              {sentence ? (
                boldNumbers(claim)
              ) : (
                <>
                  {twoLines(claim).filter(Boolean).map((line) => (
                    <Fragment key={line}>
                      {boldNumbers(line)}
                      <br />
                    </Fragment>
                  ))}
                  <b className="ink">{ctx.role ? `${ctx.role} 지원자,` : '지원자,'}</b>
                  <br />
                  <b className="ink">{ctx.name}</b>입니다
                </>
              )}
            </h1>
          </div>
          <p className="pf-contacts">
            {ctx.contacts.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </p>
        </div>
        <div className="pf-cover-right">
          <div className="pf-idcard">
            <span className="pf-idcard-hole" />
            {ctx.photo ? <img src={ctx.photo} alt="" /> : <span className="pf-idcard-ph">{ctx.name.slice(0, 1)}</span>}
            <strong>{ctx.name}</strong>
            {school && <span className="pf-idcard-sub">{school}</span>}
            <span className="pf-idcard-line" />
            <dl>
              {ctx.role && (
                <>
                  <dt>지원 직무</dt>
                  <dd>{ctx.role}</dd>
                </>
              )}
              {orgs.length > 0 && (
                <>
                  <dt>경력</dt>
                  <dd>{orgs.join(', ')}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}

function Contents({ ctx, items }: { ctx: DeckCtx; items: { title: string; sub: string }[] }) {
  return (
    <section className="pf-sheet pf-toc">
      <div className="pf-s">
        <PageTag ctx={ctx} label="목차" />
        <div className="pf-toc-left">
          <p className="pf-toc-kick">목차</p>
          <h1>
            이 포트폴리오에
            <br />
            담은 내용
          </h1>
          <p className="pf-toc-who">
            {ctx.company && (
              <>
                {ctx.company}
                <br />
              </>
            )}
            {ctx.role && (
              <>
                {ctx.role} 지원
                <br />
              </>
            )}
            {ctx.name}
          </p>
        </div>
        <ol className="pf-toc-list">
          {items.map((it, i) => (
            <li key={`${i}-${it.title}`}>
              <span>{two(i + 1)}</span>
              <strong>{it.title}</strong>
              <em>{it.sub}</em>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** 자기소개: 왼쪽 사진, 학력, 자격, 오른쪽 경험 연표 (사례가 있는 곳은 굵게) */
function IntroPage({ ctx, no, p, cards, used }: { ctx: DeckCtx; no: number; p: Profile; cards: Experience[]; used: Set<string> }) {
  const schools = (p.resumeInfo?.education ?? []).filter((e) => e.school.trim());
  const certs = [...(p.certifications ?? [])].sort((a, b) => b.date.localeCompare(a.date));
  // 사례가 있는 회사는 회사 이름으로 굵게, 나머지 경험은 경험 이름으로. 최근 것이 위
  const start = (period: string) => /(\d{4})\D?(\d{1,2})?/.exec(period)?.slice(1).map((x) => (x ?? '0').padStart(2, '0')).join('.') ?? '';
  const timeline = [
    ...masterGroups({ experiences: cards.filter((c) => used.has(c.org.trim())) }).map((g) => ({ key: g.org, name: g.org, period: g.periods.join(', '), main: true })),
    ...cards.filter((c) => !used.has(c.org.trim())).map((c) => ({ key: c.id, name: c.title, period: c.period, main: false })),
  ]
    .sort((a, b) => start(b.period).localeCompare(start(a.period)))
    .slice(0, 11);
  return (
    <Page ctx={ctx} no={no} title="자기소개">
      <div className="pf-cols">
        <div className="pf-col pf-intro-left">
          <div className="pf-intro-who">
            {ctx.photo ? <img src={ctx.photo} alt="" /> : <span className="pf-intro-ph">{ctx.name.slice(0, 1)}</span>}
            <div>
              <strong>{ctx.name}</strong>
              {ctx.role && <span>{ctx.role} 지원</span>}
            </div>
          </div>
          {schools.length > 0 && (
            <div>
              <h2 className="pf-h2">학력</h2>
              {schools.map((e) => (
                <div key={e.id} className="pf-school">
                  <strong>{[e.school, e.major].filter(Boolean).join(' ')}</strong>
                  {(e.period || e.note) && <span>{[e.period, e.note].filter(Boolean).join(', ')}</span>}
                </div>
              ))}
            </div>
          )}
          {certs.length > 0 && (
            <div>
              <h2 className="pf-h2">자격</h2>
              <div className="pf-certs">
                {certs.slice(0, 6).map((c) => (
                  <Fragment key={`${c.name}-${c.date}`}>
                    <span>{c.date}</span>
                    <strong>{c.name}</strong>
                  </Fragment>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="pf-col pf-intro-right">
          <h2 className="pf-h2">경험</h2>
          <ol className="pf-timeline">
            {timeline.map((t) => (
              <li key={t.key} className={t.main ? 'on' : ''}>
                <span>{t.period}</span>
                <strong>{t.name}</strong>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Page>
  );
}

/** 지원동기: 한 문장, 회사 숫자 택, 출처, 왜 회사, 왜 직무, 왜 나 */
function MotivePage({ ctx, no, d, company }: { ctx: DeckCtx; no: number; d: PortfolioDraft; company: string }) {
  const w = d.motive.why ?? { company: '', role: '', me: '' };
  // 예전 초안은 세 칸이 없어 한 문단(text)을 회사 칸에 둔다
  // 마스터는 회사 칸을 비워 둔다 (취준 마스터처럼 회사마다 채우는 자리)
  const cols = [
    { h: company ? `왜 ${company}인가` : '왜 이 회사인가', t: w.company || d.motive.text, blank: !company },
    { h: `왜 ${ctx.role || '이 직무'}인가`, t: w.role, blank: false },
    { h: `왜 ${ctx.name}인가`, t: w.me, blank: false },
  ].filter((c) => c.t || c.blank);
  const facts = d.motive.facts;
  const sources = [...new Set(facts.map((f) => f.source))];
  return (
    <Page ctx={ctx} no={no} title="지원동기" sub={company || undefined}>
      {d.headlines?.motive && <p className="pf-motive-line">{boldNumbers(d.headlines.motive)}</p>}
      {facts.length > 0 && (
        <div className="pf-tags" style={{ '--n': facts.length } as CSSProperties}>
          {facts.map((f, i) => (
            <div key={`${f.value}-${f.label}`} className={`pf-ntag ${i >= 2 ? 'lt' : ''}`}>
              <span>{f.label}</span>
              <strong>{f.value}</strong>
            </div>
          ))}
        </div>
      )}
      {sources.length > 0 && <p className="pf-source">출처: {sources.join(', ')}</p>}
      <div className="pf-cols">
        {cols.map((c, i) => (
          <div key={c.h} className={`pf-col pf-why ${c.blank ? 'is-blank' : ''}`} style={{ flex: i === 0 && cols.length > 1 && !c.blank ? 1.25 : 1 }}>
            <h2 className="pf-h2">{c.h}</h2>
            {c.blank ? <p className="pf-blank">공고를 고르면 회사 소식과 숫자로 채워요</p> : <p>{c.t}</p>}
          </div>
        ))}
      </div>
    </Page>
  );
}

const numOf = (t: string) => {
  const m = /-?[\d,]*\.?\d+/.exec(t);
  return m ? Number(m[0].replace(/,/g, '')) : NaN;
};
/** 숫자 뒤 단위 (건, %, 곳). 둘을 견줄 수 있는지 볼 때 쓴다 */
const unitOf = (t: string) => /[\d.,]+\s*([^\d\s]*)/.exec(t)?.[1] ?? '';

/** 전후가 모두 %면 몇 %p 올랐는지 (손 포트폴리오의 "70.3%p 개선") */
function pointGap(before: string, after: string): string {
  if (!before.includes('%') || !after.includes('%')) return '';
  const gap = numOf(after) - numOf(before);
  if (!Number.isFinite(gap) || !gap) return '';
  return `${gap > 0 ? '+' : ''}${Math.round(gap * 10) / 10}%p`;
}

/** 사례 칸 위 그림 */
function CaseVisual({ c }: { c: PortfolioCase }) {
  if (c.visual === 'beforeAfter' && /\d/.test(c.before.value) && /\d/.test(c.after.value)) {
    const gap = pointGap(c.before.value, c.after.value);
    return (
      <div className="pf-ba">
        <div>
          <span className="pf-ba-l">{c.after.label || c.before.label}</span>
          <span className="pf-ba-v">
            <span className="was">{c.before.value}</span>
            <i>→</i>
            <strong>{c.after.value}</strong>
          </span>
        </div>
        {gap && <b className="pf-ba-gap">{gap}</b>}
      </div>
    );
  }
  if (c.visual === 'steps' && c.steps.length) {
    return (
      <div className={`pf-steps ${c.steps.length > 3 ? 'is-wrap' : ''}`} style={{ '--cols': c.steps.length === 4 ? 2 : 3 } as CSSProperties}>
        {c.steps.map((s, i) => (
          <Fragment key={s}>
            {i > 0 && c.steps.length <= 3 && <i>›</i>}
            <span>
              <em>{two(i + 1)}</em>
              {s}
            </span>
          </Fragment>
        ))}
      </div>
    );
  }
  if (c.visual === 'items' && c.steps.length) {
    // 바꾼 예("창신1동 → 창신동")는 전후 두 칸으로
    if (c.steps.every((s) => s.includes('→'))) {
      return (
        <div className="pf-map">
          {c.steps.map((s) => {
            const [from, to] = s.split('→').map((x) => x.trim());
            return (
              <Fragment key={s}>
                <span>{from}</span>
                <i>→</i>
                <b>{to}</b>
              </Fragment>
            );
          })}
        </div>
      );
    }
    return (
      <div className="pf-itemlist">
        {c.steps.map((s) => {
          const at = s.indexOf(':');
          return at > 0 ? (
            <span key={s}>
              <b>{s.slice(0, at).trim()}</b>
              <em>{s.slice(at + 1).trim()}</em>
            </span>
          ) : (
            <span key={s}>{s}</span>
          );
        })}
      </div>
    );
  }
  if (!c.numbers.length) return null;
  // 같은 단위 두 값(평균 약 230건, 하루 최대 518건)은 막대로 견준다
  const [a, b] = c.numbers;
  if (c.numbers.length === 2 && unitOf(a.value) && unitOf(a.value) === unitOf(b.value) && numOf(a.value) > 0 && numOf(b.value) > 0 && numOf(a.value) !== numOf(b.value)) {
    const max = Math.max(numOf(a.value), numOf(b.value));
    return (
      <div className="pf-bars">
        {c.numbers.map((n) => (
          <div key={n.label} className={numOf(n.value) === max ? 'on' : ''}>
            <span>{n.label}</span>
            <i style={{ width: `${Math.max(12, (numOf(n.value) / max) * 100)}%` }} />
            <b>{n.value}</b>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="pf-tags is-small" style={{ '--n': Math.min(c.numbers.length, 2) } as CSSProperties}>
      {c.numbers.slice(0, 2).map((n, i) => (
        <div key={`${n.value}-${n.label}`} className={`pf-ntag ${i ? 'lt' : ''}`}>
          <span>{n.label}</span>
          <strong>{n.value}</strong>
        </div>
      ))}
    </div>
  );
}

/** 그림 아래 줄: AI가 다듬은 것, 예전 초안이면 경험에 내가 쓴 칸 그대로 */
function caseRows(c: PortfolioCase, card?: Experience): { label: string; text: string }[] {
  if (c.rows?.length) return c.rows;
  if (!card) return c.context ? [{ label: '행동', text: c.context }] : [];
  return masterGroups({ experiences: [card] })[0]?.items[0]?.fields.map((f) => ({ label: f.label, text: f.text })) ?? [];
}

const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥'];

function CaseColumn({ c, card, mark }: { c: PortfolioCase; card?: Experience; mark?: string }) {
  const rows = caseRows(c, card);
  const table = c.table?.head.length ? c.table : null;
  // 표는 행동 줄 바로 뒤에 둔다 (손 포트폴리오의 업종별 패키지 표 자리)
  const at = table ? Math.max(0, rows.findIndex((r) => r.label === '행동')) + 1 : -1;
  const examples = c.examples ?? [];
  // 글이 넉넉한 칸만 줄 사이를 벌려 칸을 채운다. 짧은 칸은 위로 모은다 (손 포트폴리오의 top 칸)
  const full = rows.reduce((n, r) => n + r.text.length, 0) + examples.join('').length + (table ? 120 : 0) >= 200;
  return (
    <div className={`pf-col ${full ? 'is-full' : ''}`}>
      <h2 className="pf-h2">
        {mark && `${mark} `}
        {c.title}
      </h2>
      <CaseVisual c={c} />
      {rows.map((r, i) => (
        <Fragment key={`${r.label}-${r.text.slice(0, 12)}`}>
          <div className={`pf-row${r.label ? '' : ' is-nb'}`}>
            {r.label && <b>{r.label}</b>}
            <span>{r.text}</span>
          </div>
          {table && i + 1 === at && (
            <table className="pf-table">
              <thead>
                <tr>
                  {table.head.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.join('|')}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Fragment>
      ))}
      {examples.length > 0 && (
        <div className="pf-examples">
          <b>사례</b>
          {examples.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
    </div>
  );
}

interface OrgPage {
  /** 그 회사 사례 전체 수와 이 장 첫 칸의 순번 (칸 번호 ①②③을 이어서 매긴다) */
  total: number;
  first: number;
  org: string;
  role: string;
  period: string;
  scope: string;
  cases: { c: PortfolioCase; card?: Experience }[];
}

/** 사례를 회사별로 묶는다. 처음 나온 순서를 지키고, 한 장에 3칸까지 (넘치면 다음 장으로 이어진다) */
function orgPages(cases: PortfolioCase[], cards: Experience[]): OrgPage[] {
  const groups = new Map<string, OrgPage>();
  for (const c of cases) {
    const card = caseCard(cards, c.cardId);
    const org = card?.org.trim() || '그 밖의 경험';
    const g = groups.get(org) ?? { total: 0, first: 0, org, role: '', period: '', scope: '', cases: [] };
    if (card) {
      g.role ||= card.role?.trim() ?? '';
      g.period ||= card.period.trim();
      g.scope ||= card.scope?.trim() ?? '';
    }
    g.cases.push({ c, card });
    groups.set(org, g);
  }
  return [...groups.values()].flatMap((g) => {
    // 칸이 넘치면 장마다 고르게 나눈다 (4칸이면 3+1 말고 2+2)
    const per = Math.ceil(g.cases.length / Math.ceil(g.cases.length / 3));
    const out: OrgPage[] = [];
    for (let i = 0; i < g.cases.length; i += per) out.push({ ...g, total: g.cases.length, first: i, cases: g.cases.slice(i, i + per) });
    return out;
  });
}

function OrgSheet({ ctx, no, g, n, intro, duties, work, first }: { ctx: DeckCtx; no: number; g: OrgPage; n: number; intro: string; duties: string[]; work: { name: string; text: string }[]; first: number }) {
  const one = g.cases.length === 1;
  const side = work.length >= 3 ? work : duties.map((t) => ({ name: t, text: '' }));
  return (
    <Page
      ctx={ctx}
      no={no}
      title={g.org}
      sub={`경력 ${n}`}
      className={`pf-org ${g.cases.length >= 3 || (work.length >= 3 && first === 0 && !one) ? 'is-dense' : ''} ${one ? 'is-one' : ''}`}
      meta={
        <>
          <b>{g.role || '맡은 일'}</b>
          {g.period && ` · ${g.period}`}
          {g.scope && (
            <>
              <br />
              {g.scope}
            </>
          )}
        </>
      }
    >
      {/* 그곳이 어떤 곳이고 무슨 일을 했는지 한 문장 (손 포트폴리오 쿠팡 장 머리 아래). 이어지는 장에는 두지 않는다 */}
      {intro && first === 0 && <p className="pf-orgintro">{boldNumbers(intro)}</p>}
      {/* 그 회사의 업무 흐름 띠 (손 포트폴리오의 쿠팡 장 맨 위). 이어지는 장에는 두지 않는다 */}
      {work.length >= 3 && first === 0 && !one && (
        <div className="pf-work" style={{ '--n': work.length } as CSSProperties}>
          {work.map((w) => (
            <div key={w.name}>
              <b>{w.name}</b>
              {w.text}
            </div>
          ))}
        </div>
      )}
      <div className="pf-cols">
        {g.cases.map(({ c, card }, i) => (
          <CaseColumn key={`${c.cardId}-${i}`} c={c} card={card} mark={g.total > 1 ? CIRCLED[first + i] : undefined} />
        ))}
        {/* 사례가 하나뿐인 회사는 옆에 그곳에서 맡은 일을 둔다 (한 칸이 장 전체로 늘어나지 않게) */}
        {/* 업무 띠가 있으면 띠 대신 이 칸에 업무 이름과 설명을 둔다 (같은 말이 두 번 나오지 않게) */}
        {one && (side.length > 0) && (
          <div className="pf-col pf-duties">
            <h2 className="pf-h2">맡은 일</h2>
            <div className="pf-itemlist">
              {side.map((w) => (
                <span key={w.name}>
                  {w.text ? <b>{w.name}</b> : w.name}
                  {w.text && <em>{w.text}</em>}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Page>
  );
}

function Closing({ ctx }: { ctx: DeckCtx }) {
  return (
    <section className="pf-sheet pf-closing">
      <div className="pf-s">
        <div className="pf-thanks">
          <strong>감사합니다</strong>
          <span className="pf-thanks-name">{ctx.name}</span>
          {ctx.contacts.length > 0 && (
            <>
              <span className="pf-idcard-line" />
              <p className="pf-contacts">
                {ctx.contacts.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </p>
            </>
          )}
          {ctx.company && <CompanyMark company={ctx.company} url={ctx.url} size={40} />}
        </div>
      </div>
    </section>
  );
}

/** 회사 일이 아닌 활동 (공모전, 봉사, 동아리, 학교). 손 포트폴리오처럼 한 장에 카드로 모은다 */
const ACTIVITY_RE = /대학교|학교|동아리|봉사|기획단|서포터즈|공모전|콘테스트|캠프|학생회|펀딩|대외활동/;
export function isActivity(card?: Experience): boolean {
  if (!card) return false;
  return ACTIVITY_RE.test(`${card.org} ${card.title}`) || /^(팀원|팀장|회원|부원|멤버|봉사)/.test(card.role?.trim() ?? '');
}

/** 활동 제목에서 상 이름이나 순위를 뗀다 ("강소기업 분석 콘테스트 우수상" → 우수상) */
const badgeOf = (t: string) => /(대상|최우수상|우수상|장려상|금상|은상|동상|입상|\d+위|채택|\d+%\s*달성)/.exec(t)?.[1] ?? '';

interface ActItem {
  key: string;
  title: string;
  meta: string;
  line: string;
  badge: string;
  period: string;
}

/** 경험 카드 하나를 활동 목록 한 줄로 (첫 칸 첫 문장) */
function actItem(card: Experience, c?: PortfolioCase): ActItem {
  const text = (c ? caseRows(c, card) : masterGroups({ experiences: [card] })[0]?.items[0]?.fields ?? []).map((f) => f.text).find(Boolean) ?? '';
  const line = /^.*?[다요]\./.exec(text)?.[0] ?? text;
  return {
    key: card.id,
    title: card.title || c?.title || '',
    meta: [card.org, card.period, card.role].filter(Boolean).join(' · '),
    line,
    badge: badgeOf(`${card.title} ${c?.title ?? ''}`),
    period: card.period,
  };
}

/** 대외활동: 사례가 있는 활동 하나는 왼쪽에 크게, 나머지 활동과 경력은 오른쪽 목록으로 (손 포트폴리오 06장 모양) */
function ActivitySheet({ ctx, no, lead, list }: { ctx: DeckCtx; no: number; lead?: { c: PortfolioCase; card?: Experience }; list: ActItem[] }) {
  const years = [lead?.card?.period, ...list.map((x) => x.period)].map((p) => /\d{4}/.exec(p ?? '')?.[0]).filter(Boolean) as string[];
  const meta = years.length ? [...new Set([Math.min(...years.map(Number)), Math.max(...years.map(Number))])].join(' – ') : undefined;
  return (
    <Page ctx={ctx} no={no} title="대외활동" meta={meta} className="pf-actpage">
      <div className="pf-cols">
        {lead && <CaseColumn c={lead.c} card={lead.card} />}
        {/* 활동이 하나뿐이면 옆에 그 활동의 정보를 둔다 (한 칸이 장 전체로 늘어나지 않게) */}
        {lead?.card && !list.length && (
          <div className="pf-col pf-duties">
            <h2 className="pf-h2">활동 정보</h2>
            <div className="pf-itemlist">
              {[
                ['이름', lead.card.title],
                ['주관', lead.card.org],
                ['기간', lead.card.period],
                ['역할', lead.card.role],
                ['결과', badgeOf(`${lead.card.title} ${lead.c.title}`)],
              ]
                .filter(([, v]) => v?.trim())
                .map(([k, v]) => (
                  <span key={k}>
                    <b>{k}</b> {v}
                  </span>
                ))}
            </div>
          </div>
        )}
        {list.length > 0 && (
          <div className={`pf-col pf-acts ${lead ? '' : 'is-wide'}`}>
            <h2 className="pf-h2">{lead ? '그 밖의 활동과 경력' : '활동과 경력'}</h2>
            {list.map((x) => (
              <div key={x.key} className={`pf-act ${x.badge ? 'on' : ''}`}>
                <div className="pf-act-head">
                  <b>{x.title}</b>
                  {x.badge && <span>{x.badge}</span>}
                </div>
                {x.meta && <span className="pf-act-meta">{x.meta}</span>}
                {x.line && <p>{x.line}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Page>
  );
}

/** 그 회사의 맡은 일과 업무 띠 (AI가 쓴 회사 이름이 조금 달라도 찾는다) */
function orgProfile(profile: PortfolioDraft['profile'], org: string): { intro: string; duties: string[]; work: { name: string; text: string }[] } {
  const p = profile.find((x) => x.org === org || org.startsWith(x.org) || x.org.startsWith(org));
  return { intro: p?.intro ?? '', duties: p?.duties ?? [], work: p?.work ?? [] };
}

/** 사례가 있는 회사 이름들 (표지 경력 줄, 연표 굵게) */
function usedOrgs(pages: OrgPage[]): string[] {
  return [...new Set(pages.map((g) => g.org))];
}

function Deck({ ctx, p, cards, d, kicker, company }: { ctx: DeckCtx; p: Profile; cards: Experience[]; d: PortfolioDraft; kicker: string; company?: string }) {
  const acts = d.cases.map((c) => ({ c, card: caseCard(cards, c.cardId) })).filter((x) => isActivity(x.card));
  const pages = orgPages(
    d.cases.filter((c) => !isActivity(caseCard(cards, c.cardId))),
    cards,
  );
  const orgs = usedOrgs(pages);
  // 사례가 가장 긴 활동을 왼쪽에 크게, 나머지 활동과 사례 없는 경험은 오른쪽 목록 (최근 것이 위)
  const lead = [...acts].sort((a, b) => caseRows(b.c, b.card).length - caseRows(a.c, a.card).length)[0];
  const start = (p: string) => /(\d{4})\D?(\d{1,2})?/.exec(p)?.slice(1).map((x) => (x ?? '0').padStart(2, '0')).join('') ?? '';
  const actList = [
    ...acts.filter((x) => x !== lead && x.card).map((x) => actItem(x.card!, x.c)),
    ...cards.filter((c) => !orgs.includes(c.org.trim()) && !acts.some((x) => x.card?.id === c.id)).map((c) => actItem(c)),
  ]
    .sort((a, b) => start(b.period).localeCompare(start(a.period)))
    .slice(0, 6);
  const hasActs = !!lead || actList.length >= 2;
  const school = (p.resumeInfo?.education ?? []).filter((e) => e.school.trim()).map((e) => [e.school, e.major].filter(Boolean).join(' '))[0] ?? '';
  // 맞춤본은 회사 칸이 있을 때, 마스터는 왜 직무, 왜 나가 있을 때 지원동기 장을 둔다
  const hasMotive = company ? !!(d.headlines?.motive || d.motive.text || d.motive.why?.company || d.motive.facts.length) : !!(d.motive.why?.role || d.motive.why?.me);
  const toc = [
    { title: '자기소개', sub: '' },
    ...(hasMotive ? [{ title: '지원동기', sub: company ?? '' }] : []),
    ...pages.map((g, i) => ({ title: `경력 ${orgs.indexOf(g.org) + 1} ${g.org}`, sub: g.cases.map((x) => x.c.title).join(', ') + (pages.findIndex((x) => x.org === g.org) !== i ? ' (이어서)' : '') })),
    ...(hasActs ? [{ title: '대외활동', sub: [lead?.card?.title || lead?.c.title, ...actList.map((x) => x.title)].filter(Boolean).slice(0, 3).join(', ') }] : []),
    { title: '마무리', sub: '' },
  ];
  let no = 0;
  return (
    <>
      <Cover ctx={ctx} claim={d.claim || ctx.name} kicker={kicker} orgs={orgs} school={school} />
      <Contents ctx={ctx} items={toc} />
      <IntroPage ctx={ctx} no={++no} p={p} cards={cards} used={new Set(orgs)} />
      {hasMotive && <MotivePage ctx={ctx} no={++no} d={d} company={company ?? ''} />}
      {pages.map((g, i) => (
        <OrgSheet key={`${g.org}-${i}`} ctx={ctx} no={++no} g={g} n={orgs.indexOf(g.org) + 1} first={g.first} {...orgProfile(d.profile, g.org)} />
      ))}
      {hasActs && <ActivitySheet ctx={ctx} no={++no} lead={lead} list={actList} />}
      <Closing ctx={ctx} />
    </>
  );
}

function TailoredDeck({ goal, d, cards, name, profile }: { goal: Goal; d: PortfolioDraft; cards: Experience[]; name: string; profile: Profile }) {
  const ctx = deckCtx(profile, name, goal.company, goal.role, goal.posting?.url);
  return <Deck ctx={ctx} p={profile} cards={cards} d={d} company={goal.company} kicker={[goal.company, goal.role && `${goal.role} 지원`].filter(Boolean).join(' · ')} />;
}

/** 마스터 포트폴리오 덱: 표지, 목차, 자기소개, 경력마다 한 장, 감사합니다. 회사 자리는 비운다 */
function MasterDeck({ d, cards, profile, name }: { d: MasterPortfolioDraft | PortfolioDraft; cards: Experience[]; profile: Profile; name: string }) {
  const ctx = deckCtx(profile, name);
  // 저장된 마스터는 다듬기를 거친 PortfolioDraft 모양 (지원동기의 왜 직무, 왜 나가 motive.why에 있다)
  const why = 'motive' in d ? d.motive.why : 'why' in d ? { company: '', ...d.why } : undefined;
  const full: PortfolioDraft = {
    claim: d.claim,
    keyNumbers: d.keyNumbers,
    headlines: { motive: '', tasks: '', plan: '' },
    motive: { facts: [], text: '', why: { company: '', role: why?.role ?? '', me: why?.me ?? '' } },
    tasks: [],
    profile: d.profile,
    cases: d.cases.map((c) => ({ ...c, atCompany: '' })),
    plan: [],
    closing: '',
    // 피드백으로 색이나 장 모양을 고쳤으면 그대로
    design: 'design' in d && d.design ? d.design : { brand: '', accent: '', style: 'paper' },
  };
  return <Deck ctx={ctx} p={profile} cards={cards} d={full} kicker={ctx.role ? `${ctx.role} 지원` : '포트폴리오'} />;
}

/** AI가 그린 덱에 늘 깔아 두는 틀: 장 크기, 인쇄 쪽 크기 */
const DECK_BASE = `html,body{margin:0;padding:0;background:transparent}
.deck{display:flex;flex-direction:column;gap:20px;font-family:'Pretendard Variable',Pretendard,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;color:#15181e;word-break:keep-all;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.deck .page{width:1123px;height:794px;overflow:hidden;position:relative;box-sizing:border-box;flex:none;border-radius:10px;box-shadow:0 6px 24px rgba(20,20,40,.08)}
.deck img[data-slot=photo]{object-fit:cover}
@page{size:1123px 794px;margin:0}`;
/** AI CSS 뒤에 붙여 장 크기와 간격은 바꾸지 못하게 한다. 화면 높이 계산과 PDF 쪽 나눔이 이 값에 기대요 */
const DECK_LOCK = `.deck{display:flex!important;flex-direction:column!important;align-items:flex-start!important;gap:20px!important;padding:0!important;margin:0!important;border:0!important;background:transparent!important;width:1123px!important;transform:none!important}
.deck .page{width:1123px!important;height:794px!important;min-height:0!important;max-height:none!important;margin:0!important;flex:none!important;overflow:hidden!important;transform:none!important}
.deck img[data-slot=logo]{width:auto!important;min-height:36px!important;max-width:260px!important;object-fit:contain!important}
@media print{html,body{background:none!important}body{zoom:1!important}.deck{gap:0!important}.deck .page{border-radius:0!important;box-shadow:none!important;break-after:page;page-break-after:always}.deck .page:last-child{break-after:auto;page-break-after:auto}}`;
const DECK_GAP = 20;

/**
 * 회사 컨셉 덱. 서버가 거른 HTML을 스크립트가 돌지 않는 iframe에 띄우고(sandbox, CSP),
 * 화면 폭에 맞춰 줄이고, 사진과 회사 로고 자리를 채운다
 */
function DeckFrame({ deck, photo, company, url }: { deck: PortfolioDeck; photo?: string; company: string; url?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(600);
  const html = useMemo(
    () =>
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: http: https:; font-src data:"><style>${DECK_BASE}\n${deck.css}\n${DECK_LOCK}</style></head><body><div class="deck">${deck.pages.join('')}</div></body></html>`,
    [deck],
  );
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => {
      const doc = el.contentDocument;
      if (!doc?.body) return;
      const scale = el.clientWidth / 1123;
      doc.body.style.zoom = String(scale);
      const n = deck.pages.length;
      setHeight(Math.ceil((n * 794 + (n - 1) * DECK_GAP) * scale) + 4);
      doc.querySelectorAll<HTMLImageElement>('img[data-slot]').forEach((img) => {
        const src = img.dataset.slot === 'photo' ? photo : logoUrl(company, url);
        if (src) img.src = src;
        else img.style.visibility = 'hidden';
      });
      fixContrast(doc);
      // AI가 글을 넘치게 그린 쪽은 잘리지 않게 내용을 조금씩 줄인다
      doc.querySelectorAll<HTMLElement>('.page:not([data-fit])').forEach((page) => {
        page.dataset.fit = '1';
        const kids = [...page.children] as HTMLElement[];
        for (let k = 0.95; page.scrollHeight > 796 && k >= 0.7; k -= 0.05) {
          kids.forEach((c) => (c.style.zoom = k.toFixed(2)));
        }
        // 장 안의 칸(overflow를 막은 상자)에서 잘린 글은 그 칸 안만 줄인다. 칸 크기는 그대로 둔다
        for (const box of clippingBoxes(page)) {
          const inner = [...box.children] as HTMLElement[];
          for (let k = 0.95; clipped(box) > 2 && k >= 0.6; k -= 0.05) inner.forEach((c) => (c.style.zoom = k.toFixed(2)));
        }
      });
    };
    el.addEventListener('load', fit);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    fit();
    return () => {
      el.removeEventListener('load', fit);
      ro.disconnect();
    };
  }, [deck, photo, company, url]);
  return <iframe ref={frame} className="pf-frame" title={`${company} 맞춤 포트폴리오`} sandbox="allow-same-origin allow-modals" srcDoc={html} style={{ height }} />;
}

/** 만들기 전에 AI가 웹에서 찾아본 회사, 주력 상품, 산업과 거기서 잡은 방향 */
function ConceptCard({ c }: { c: PortfolioConcept }) {
  const host = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, '');
    } catch {
      return u;
    }
  };
  const rows: [string, ReactNode][] = [
    ['주력 상품', c.products.length ? c.products.map((p) => <span key={p.name}><b>{p.name}</b> {p.what}</span>) : ''],
    ['산업', [c.industry, c.trend].filter(Boolean).join(' ')],
    ['이 직무', c.roleFocus],
    ['앞세운 경험', c.contentAngle.length ? c.contentAngle.map((x) => <span key={x}>{x}</span>) : ''],
    ['디자인', c.motif],
    ['벤치마크', c.look ? [<span key="s">{c.look.signature.join(', ')}</span>, c.colors.length ? <span key="c" className="pf-swatches">{c.colors.map((x) => <i key={x} style={{ background: x }} title={x} />)}</span> : null] : ''],
    ['찾아본 곳', c.sources.length ? c.sources.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer">{host(u)}</a>) : ''],
  ];
  return (
    <details className="pf-concept">
      <summary>회사 분석 {c.products[0] ? <span className="muted">{c.products.map((p) => p.name).join(', ')}</span> : null}</summary>
      <dl>
        {rows.filter(([, v]) => (Array.isArray(v) ? v.length : v)).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** 칸 안에서 잘려 안 보이는 글이 몇 px인지 (그 칸이나 안쪽 overflow 칸 끝을 넘은 만큼, 화면 px) */
function clipped(root: HTMLElement): number {
  const win = root.ownerDocument.defaultView;
  if (!win) return 0;
  const bottom = root.getBoundingClientRect().bottom;
  let worst = 0;
  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    if (el.children.length || !el.textContent?.trim()) return;
    let edge = bottom;
    for (let a = el.parentElement; a && a !== root; a = a.parentElement) {
      if (win.getComputedStyle(a).overflowY !== 'visible') edge = Math.min(edge, a.getBoundingClientRect().bottom);
    }
    worst = Math.max(worst, el.getBoundingClientRect().bottom - edge);
  });
  return worst;
}

/** 장 안에서 글을 잘라 먹는 칸들 (overflow를 막았고 안쪽 글이 넘친 상자) */
function clippingBoxes(page: HTMLElement): HTMLElement[] {
  const win = page.ownerDocument.defaultView;
  if (!win) return [];
  return [...page.querySelectorAll<HTMLElement>('*')].filter((el) => win.getComputedStyle(el).overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 2 && el.textContent?.trim());
}

/** rgb(a) 글을 [r, g, b, a]로 */
function rgba(c: string): number[] | null {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) return null;
  const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [v[0], v[1], v[2], v[3] ?? 1];
}
const lum = ([r, g, b]: number[]) => {
  const f = (x: number) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/**
 * AI가 흰 카드 안에 흰 글자를 쓰는 일이 있어서, 글자 바로 밑 단색 바탕과 거의 같은 색인 글은 진하거나 밝게 바꾼다.
 * 그라데이션 바탕은 색을 알 수 없어 그대로 둔다
 */
function fixContrast(doc: Document) {
  const win = doc.defaultView;
  if (!win) return;
  doc.querySelectorAll<HTMLElement>('.page *').forEach((el) => {
    if (el.dataset.cfix || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) return;
    const fg = rgba(win.getComputedStyle(el).color);
    if (!fg) return;
    let bg: number[] | null = null;
    for (let p: HTMLElement | null = el; p; p = p.parentElement) {
      const cs = win.getComputedStyle(p);
      if (cs.backgroundImage !== 'none') return;
      const c = rgba(cs.backgroundColor);
      if (c && c[3] > 0.6) {
        bg = c;
        break;
      }
      if (p.classList.contains('page')) break;
    }
    bg ??= [255, 255, 255, 1];
    if (ratio(fg, bg) >= 1.8) return;
    el.dataset.cfix = '1';
    // 작은 칸 이름은 흐린 색을 살려 두고, 값과 큰 글은 진하게
    const small = parseFloat(win.getComputedStyle(el).fontSize) < 15;
    el.style.color = lum(bg) > 0.4 ? (small ? '#5b6170' : '#15181e') : small ? '#d5d9e4' : '#ffffff';
  });
}

/** 덱을 그릴 때 보내는 지원자 사실 */
function deckFacts(p: Profile, name: string, role: string) {
  const info = currentResumeInfo(p);
  return {
    name,
    role,
    contacts: [info.phone, info.email].map((t) => t?.trim() ?? '').filter(Boolean),
    education: (info.education ?? []).filter((e) => e.school.trim()).map((e) => [e.period, e.school, e.major, e.note].filter(Boolean).join(' ')),
    certs: (p.certifications ?? []).map((c) => [c.date, c.name].filter(Boolean).join(' ')),
    timeline: p.experiences.map((c) => ({ id: c.id, period: c.period.trim(), org: c.org.trim(), role: c.role?.trim() ?? '', title: c.title.trim() })),
    hasPhoto: !!info.photo,
  };
}

const when = (iso: string) => {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? '' : `${t.getMonth() + 1}.${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};

/**
 * 버전 목록과 피드백 칸. 만들 때마다, 피드백으로 고칠 때마다 버전이 하나씩 쌓이고
 * 고른 버전을 덱에 띄워 보거나 그 버전을 PDF로 받는다
 */
function PortfolioVersions({
  doc,
  setDoc,
  deck,
  fileName,
  revise,
}: {
  doc: PortfolioDoc;
  setDoc: (next: PortfolioDoc) => void;
  deck: React.RefObject<HTMLDivElement | null>;
  fileName: string;
  revise: (draft: PortfolioDraft, feedback: string, signal: AbortSignal) => Promise<PortfolioDraft>;
}) {
  const { busy, error, run, cancel } = useBusy();
  const [text, setText] = useState('');
  const list = portfolioVersions(doc);
  const cur = currentVersionId(doc);
  const no = list.findIndex((v) => v.id === cur) + 1;
  const save = async (id: string, n: number) => {
    if (id !== cur) {
      setDoc(pickPortfolioVersion(doc, id));
      // 고른 버전이 덱에 그려진 뒤에 뽑는다
      await new Promise((r) => setTimeout(r, 400));
    }
    await savePdf(deck.current, `${fileName}_버전${n}`);
  };
  const send = () =>
    run(async (signal) => {
      const feedback = text.trim();
      const draft = await revise(doc.draft, feedback, signal);
      setDoc(addPortfolioVersion(doc, draft, feedback));
      setText('');
      toast(`버전 ${list.length + 1}을 만들었어요`, '마음에 들지 않으면 앞 버전을 다시 골라요');
    });
  return (
    <div className="pf-versions">
      <div className="pf-vlist" role="list">
        {list.map((v, i) => (
          <div key={v.id} role="listitem" className={`pf-v${v.id === cur ? ' is-on' : ''}`}>
            <button className="pf-v-pick" onClick={() => setDoc(pickPortfolioVersion(doc, v.id))} aria-pressed={v.id === cur}>
              <b>버전 {i + 1}</b>
              <span>{when(v.createdAt)}</span>
              <em>{v.feedback || (v.draft.deck?.motif ? `디자인: ${v.draft.deck.motif}` : i === 0 ? '처음 만든 버전' : '새로 만든 버전')}</em>
            </button>
            <span className="pf-v-tools">
              <button aria-label={`버전 ${i + 1} PDF로 받기`} title="PDF로 받기" onClick={() => save(v.id, i + 1)}>
                <Download size={15} />
              </button>
              {list.length > 1 && (
                <button
                  aria-label={`버전 ${i + 1} 지우기`}
                  title="지우기"
                  onClick={() => window.confirm(`버전 ${i + 1}을 지울까요? 지우면 되돌릴 수 없어요.`) && setDoc(removePortfolioVersion(doc, v.id))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
      <div className="pf-feedback">
        <label htmlFor="pf-feedback-text">
          <MessageSquareText size={15} /> 버전 {no}에 피드백
        </label>
        <textarea
          id="pf-feedback-text"
          rows={3}
          value={text}
          maxLength={2000}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          placeholder="예: 페이히어 사례를 맨 앞으로, 색은 더 차분하게, 지원동기 첫 문장은 짧게"
        />
        {error && <div className="alert">{error}</div>}
        {busy ? (
          <InlineWaiting text="피드백대로 고치고 있어요. 2분쯤 걸려요." onCancel={() => cancel()} />
        ) : (
          <button className="btn btn--primary btn--sm" disabled={text.trim().length < 2} onClick={send}>
            <Sparkles size={15} /> 피드백대로 고치기
          </button>
        )}
      </div>
    </div>
  );
}

export function MasterPortfolioPage() {
  const j = useJourney();
  const [settings] = useSettings();
  const { busy, error, run, cancel } = useBusy();
  const ref = useRef<HTMLDivElement>(null);
  const p = j.profile;
  const groups = masterGroups(p);
  const headline = masterHeadline(p);
  const roles = p.desiredRoles.join(', ');
  const schools = (p.resumeInfo?.education ?? []).filter((e) => e.school.trim());
  const certs = p.certifications ?? [];
  const d = p.masterPortfolio?.draft;
  const name = p.name || '나';
  // 다듬은 뒤에 새로 생긴 경험이 있으면 다시 다듬으라고 알린다
  const added = d ? p.experiences.filter((c) => !d.cases.some((k) => k.cardId === c.id)).length : 0;
  const start = () =>
    run(async (signal) => {
      const draft = await api.masterPortfolio({ provider: settings.provider, ...masterPortfolioArgs(p) }, signal);
      const at = new Date().toISOString();
      j.setProfile((prev) => ({ ...prev, masterPortfolio: addPortfolioVersion(prev.masterPortfolio, draft, '', at), updatedAt: at }));
    });
  const setDoc = (next: PortfolioDoc) => j.setProfile((prev) => ({ ...prev, masterPortfolio: next, updatedAt: new Date().toISOString() }));
  const revise = (draft: PortfolioDraft, feedback: string, signal: AbortSignal) =>
    api.revisePortfolio({ provider: settings.provider, ...masterPortfolioArgs(p), master: true, feedback, draft }, signal);
  const profileSheet = (
    <>
          {(schools.length > 0 || certs.length > 0) && (
            <section className="pf-sheet pf-raw">
              <h2 className="pf-h">프로필</h2>
              <dl className="pf-kv">
                {schools.map((e) => (
                  <div key={e.id}>
                    <dt>{e.period || '학력'}</dt>
                    <dd>
                      {e.school} {e.major}
                    </dd>
                  </div>
                ))}
                {certs.map((c) => (
                  <div key={`${c.name}-${c.date}`}>
                    <dt>{c.date || '자격'}</dt>
                    <dd>{c.name}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
    </>
  );
  return (
    <div className="page pf-page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <div className="section-head">
        <h1>마스터 포트폴리오</h1>
        <span className="row">
          <a className="btn btn--ghost btn--sm" href="#/me/cards">
            <PenLine size={15} /> 경험 고치기
          </a>
          {groups.length > 0 && (
            <button className="btn btn--ghost btn--sm" onClick={() => savePdf(ref.current, `${name}_마스터_포트폴리오`)}>
              <Download size={15} /> 포트폴리오 PDF
            </button>
          )}
          {groups.length > 0 && (
            <button className="btn btn--ghost btn--sm" onClick={() => saveBundle(document.getElementById('pf-resume'), ref.current, `${name}_이력서_포트폴리오`)}>
              <FileStack size={15} /> 이력서와 함께 PDF
            </button>
          )}
        </span>
      </div>
      <p className="muted">
        내 경험을 전부 모아 둔 원본이에요. 회사마다 맞춘 포트폴리오는 여기서 골라 만들어요. 함께 뽑는 이력서는 <a href="#/me/resume">이력서 디자인</a>에서 고른 모양이에요.
      </p>
      {error && <div className="alert">{error}</div>}
      {!groups.length ? (
        <div className="card">
          <p>아직 모은 경험이 없어요. 대화로 경험을 찾으면 여기에 쌓여요.</p>
          <a className="btn btn--primary btn--sm" href="#/me/discover">
            대화로 경험 찾기
          </a>
        </div>
      ) : (
        <>
          <HiddenResume p={p} />
          {busy ? (
            <InlineWaiting text="경험마다 사례 한 장으로 다듬고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
          ) : !d ? (
            <button className="btn btn--primary" onClick={start}>
              <Sparkles size={16} /> 사례로 다듬기
            </button>
          ) : (
            <div className="cf-again">
              {added > 0 && <span className="small muted">다듬은 뒤에 경험이 {added}개 늘었어요 </span>}
              <button className="link-btn small" onClick={start}>
                <RotateCcw size={14} /> 다시 다듬기
              </button>
            </div>
          )}
          {d && p.masterPortfolio && !busy && <PortfolioVersions doc={p.masterPortfolio} setDoc={setDoc} deck={ref} fileName={`${name}_마스터_포트폴리오`} revise={revise} />}
          {d ? (
            <div className={deckClass(d)} ref={ref} style={brandStyle(d)}>
              <MasterDeck d={d} cards={j.cards} profile={p} name={name} />
            </div>
          ) : (
            <div className="pf-deck" ref={ref}>
              <section className="pf-sheet pf-raw">
                <p className="pf-cover-role">{roles ? `${roles} 지원자` : '지원자'}</p>
                <h2 className="pf-claim">{name}</h2>
                {headline && <p className="pf-cover-line">{headline}</p>}
              </section>
              {profileSheet}
          {groups.map((g, gi) => (
            <section className="pf-sheet pf-raw" key={g.org}>
              <header className="pf-band">
                <span className="pf-no">{String(gi + 1).padStart(2, '0')}</span>
                <h2 className="pf-h">{g.org}</h2>
                <span className="pf-meta">{[g.roles.join(', '), g.periods.join(', ')].filter(Boolean).join(' | ')}</span>
              </header>
              <div className="pf-cols">
                {g.items.map(({ card, fields }) => (
                  <article className="pf-item" key={card.id}>
                    <h3>{card.title}</h3>
                    {card.scope && <p className="pf-scope">{card.scope}</p>}
                    <MetricBox c={card} />
                    {fields.map((f) => (
                      <div className="pf-field" key={f.key}>
                        <span className={`pf-badge pf-badge--${f.key}`}>{f.label}</span>
                        <p>{f.text}</p>
                      </div>
                    ))}
                  </article>
                ))}
              </div>
            </section>
          ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function GoalPortfolioPage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const ref = useRef<HTMLDivElement>(null);
  const d = goal.portfolio?.draft;
  const name = j.profile.name || '나';
  const start = () =>
    run(async (signal) => {
      // 다듬어 둔 마스터 사례가 있으면 그 칸을 골라 옮긴다 (취준 때 마스터에서 맞춤본을 만든 순서)
      const content = await api.portfolio({ provider: settings.provider, ...portfolioArgs(goal, j.cards, j.profile.masterPortfolio?.draft) }, signal);
      update({ portfolio: addPortfolioVersion(goal.portfolio, await withDeck(content, signal)) });
    });
  // 다시 짠 내용을 회사 컨셉으로 그린다. 그리지 못하면 내용만 두고 기본 모양으로 보여 준다
  const withDeck = async (content: PortfolioDraft, signal: AbortSignal, feedback?: string, previous?: PortfolioDeck): Promise<PortfolioDraft> => {
    const { deck: _old, ...rest } = content;
    try {
      const deck = await api.portfolioDeck(
        {
          provider: settings.provider,
          company: goal.company,
          role: goal.role,
          postingText: goal.postingText.slice(0, 12000),
          research: portfolioArgs(goal, []).research,
          draft: rest,
          facts: deckFacts(j.profile, name, goal.role),
          ...(feedback ? { feedback } : {}),
          ...(previous ? { previous: { motif: previous.motif, css: previous.css } } : {}),
        },
        signal,
      );
      return { ...rest, deck };
    } catch (e) {
      if (signal.aborted) throw e;
      toast('회사 디자인으로 그리지 못했어요', '기본 모양으로 보여 드려요. 다시 만들면 다시 그려요');
      return rest;
    }
  };
  const revise = async (draft: PortfolioDraft, feedback: string, signal: AbortSignal) => {
    const content = await api.revisePortfolio({ provider: settings.provider, ...portfolioArgs(goal, j.cards), master: false, feedback, draft }, signal);
    return withDeck(content, signal, feedback, draft.deck);
  };
  return (
    <div className="page pf-page">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <div className="section-head">
        <h1>맞춤 포트폴리오</h1>
        {d && (
          <button className="btn btn--ghost btn--sm" onClick={() => savePdf(ref.current, `${name}_${goal.company}_포트폴리오`)}>
            <Download size={15} /> PDF로 저장
          </button>
        )}
      </div>
      <p className="muted">
        {j.profile.masterPortfolio?.draft ? '마스터 포트폴리오를 바탕으로 이 회사와 직무에 맞춰 내용을 다시 쓰고, 회사 느낌이 나는 디자인으로 새로 그려요.' : '내 경험에서 이 공고에 맞는 것을 골라 내용을 다시 쓰고, 회사 느낌이 나는 디자인으로 새로 그려요.'} 내 경험에 없는 숫자는 넣지 않아요.
      </p>
      {error && <div className="alert">{error}</div>}
      {!j.cards.length ? (
        <div className="card">
          <p>마스터 포트폴리오에 경험이 있어야 만들 수 있어요.</p>
          <a className="btn btn--primary btn--sm" href={`#/me/discover/doc/${goal.id}`}>
            대화로 경험 찾기
          </a>
        </div>
      ) : !d ? (
        busy ? (
          <InlineWaiting text="회사와 주력 상품을 찾아보고, 마스터를 바탕으로 내용을 다시 짜고, 회사 컨셉으로 장을 그리고 있어요. 3~5분 걸려요." onCancel={() => cancel()} />
        ) : (
          <>
            <button className="btn btn--primary" onClick={start}>
              <Sparkles size={16} /> 이 공고에 맞춰 만들기
            </button>
            {!j.profile.masterPortfolio?.draft && (
              <p className="small muted">
                <a href="#/me/portfolio">마스터 포트폴리오</a>를 먼저 다듬어 두면 그 사례를 그대로 골라 와요.
              </p>
            )}
            {!goal.research && <p className="small muted">회사 알아보기가 끝나면 지원동기에 회사 숫자도 넣어 드려요.</p>}
          </>
        )
      ) : (
        <>
          {goal.portfolio && !busy && <PortfolioVersions doc={goal.portfolio} setDoc={(next) => update({ portfolio: next })} deck={ref} fileName={`${name}_${goal.company}_포트폴리오`} revise={revise} />}
          {d.concept && <ConceptCard c={d.concept} />}
          <div className={deckClass(d)} ref={ref} style={brandStyle(d)}>
            {d.deck?.pages.length ? (
              <DeckFrame deck={d.deck} photo={currentResumeInfo(j.profile).photo} company={goal.company} url={goal.posting?.url} />
            ) : (
              <TailoredDeck goal={goal} d={d} cards={j.cards} name={name} profile={j.profile} />
            )}
          </div>
          <div className="cf-again">
            {busy ? (
              <InlineWaiting text="회사를 다시 찾아보고 내용과 디자인을 새로 짜고 있어요. 3~5분 걸려요." onCancel={() => cancel()} />
            ) : (
              <button className="link-btn small" onClick={start}>
                <RotateCcw size={14} /> 다시 만들기
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
