import { ArrowLeft, ArrowRight, Download, FileStack, PenLine, RotateCcw, Sparkles } from 'lucide-react';
import { Fragment, useRef, type CSSProperties } from 'react';
import { brandPalette, caseCard, commonLayout, currentResumeInfo, docForLayout, masterGroups, masterHeadline, masterPortfolioArgs, portfolioArgs, type Experience, type Goal, type MasterPortfolioDraft, type PortfolioCase, type PortfolioDraft, type Profile } from '@cc/core';
import { api } from '../lib/api.ts';
import { useSettings } from '../lib/store.ts';
import { useJourney } from '../lib/journey.ts';
import { useBusy } from '../lib/useBusy.ts';
import { InlineWaiting } from '../components/Waiting.tsx';
import { saveResumePdf } from '../lib/resumeExport.ts';
import { toast } from '../lib/celebrate.ts';
import { CompanyMark } from '../components/Jobs.tsx';
import { ResumeSheet } from '../components/resume/ResumeSheet.tsx';
import './portfolio.css';

/** AI가 고른 회사 색으로 덱을 칠할 CSS 변수. 색이 없거나 예전에 만든 것이면 앱 색 그대로 */
function brandStyle(d: PortfolioDraft): CSSProperties | undefined {
  const p = d.design?.brand ? brandPalette(d.design.brand) : null;
  if (!p) return undefined;
  return { '--pf-brand': p.brand, '--pf-brand-text': p.text, '--pf-brand-soft': p.soft, '--pf-on-brand': p.onBrand, '--pf-accent': d.design.accent || p.soft } as CSSProperties;
}

/**
 * 마스터 포트폴리오 (#/me/portfolio)와 공고 맞춤 포트폴리오 (#/goal/<id>/portfolio).
 * 모양은 사용자의 손 포트폴리오를 따른다. 마스터는 경력마다 한 장(기준, 문제, 행동, 협업, 결과 칸과 숫자 상자),
 * 맞춤본은 최신판(모두투어)처럼 표지 숫자, 지원동기, 이 직무가 하는 일, 요건 대응표, 사례 한 장씩, 입사 후 1년.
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

/** 한 장(16:9 슬라이드). 위에 장 이름과 제목, 오른쪽 위 회사 로고, 아래 이름과 쪽 번호 */
interface DeckCtx {
  name: string;
  /** 바닥 줄: "이름 · 회사 직무" */
  foot: string;
  company?: string;
  url?: string;
}

function Slide({ ctx, no, kicker, title, className = '', children }: { ctx: DeckCtx; no: number; kicker?: React.ReactNode; title?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={`pf-sheet ${className}`}>
      <div className="pf-s">
        {(kicker || title) && (
          <header className="pf-head">
            {kicker && <p className="pf-kick">{kicker}</p>}
            {title && <h2 className="pf-title">{title}</h2>}
          </header>
        )}
        {children}
        <footer className="pf-footer">
          <span>{ctx.foot}</span>
          <strong>{String(no).padStart(2, '0')}</strong>
        </footer>
      </div>
    </section>
  );
}

function BigNumbers({ items, stack = false, main = false }: { items: { value: string; label: string }[]; stack?: boolean; main?: boolean }) {
  if (!items.length) return null;
  return (
    <div className={`pf-bn ${stack ? 'is-stack' : ''} ${main ? 'is-main' : ''}`} style={{ '--n': items.length } as CSSProperties}>
      {items.map((n) => (
        <div key={`${n.value}-${n.label}`} className="pf-bn-item">
          <strong>{n.value}</strong>
          <span>{n.label}</span>
        </div>
      ))}
    </div>
  );
}

function Cover({ ctx, kicker, claim, numbers }: { ctx: DeckCtx; kicker: string; claim: string; numbers: { value: string; label: string }[] }) {
  return (
    <section className="pf-sheet pf-cover">
      <div className="pf-s">
        {ctx.company ? (
          <span className="pf-cover-logo">
            <CompanyMark company={ctx.company} url={ctx.url} size={56} />
            <span>{ctx.company}</span>
          </span>
        ) : (
          <span className="pf-cover-logo">
            <span>{ctx.name}</span>
          </span>
        )}
        <div className={`pf-cover-grid ${numbers.length ? '' : 'is-solo'}`}>
          <div className="pf-cover-main">
            <p className="pf-kick">{kicker}</p>
            <h1 className="pf-claim">{claim}</h1>
          </div>
          <BigNumbers items={numbers} stack />
        </div>
        <p className="pf-cover-name">{ctx.name}</p>
      </div>
    </section>
  );
}

/** 사례 그림: 전후 비교, 단계 흐름, 만든 것 카드, 숫자 카드 */
function CaseVisual({ c }: { c: PortfolioCase }) {
  if (c.visual === 'beforeAfter' && c.after.value) {
    return (
      <div className="pf-ba">
        <div className="pf-ba-side">
          <span className="pf-ba-k">{c.before.kicker || '이전'}</span>
          <strong className="pf-ba-num">{c.before.value || '-'}</strong>
          <span className="pf-ba-l">{c.before.label}</span>
        </div>
        <span className="pf-arrow pf-arrow--big" aria-label="에서" />
        <div className="pf-ba-side on">
          <span className="pf-ba-k">{c.after.kicker || '이후'}</span>
          <strong className="pf-ba-num">{c.after.value}</strong>
          <span className="pf-ba-l">{c.after.label}</span>
        </div>
      </div>
    );
  }
  if ((c.visual === 'steps' || c.visual === 'items') && c.steps.length) {
    if (c.visual === 'items') {
      return (
        <ol className="pf-items" style={{ '--n': c.steps.length } as CSSProperties}>
          {c.steps.map((s, i) => (
            <li key={s}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              <strong>{s}</strong>
            </li>
          ))}
        </ol>
      );
    }
    return (
      <ol className="pf-flow">
        {c.steps.map((s, i) => (
          <Fragment key={s}>
            {i > 0 && <span className="pf-arrow" aria-hidden />}
            <li className={i === c.steps.length - 1 ? 'on' : ''}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              <strong>{s}</strong>
            </li>
          </Fragment>
        ))}
      </ol>
    );
  }
  return <BigNumbers items={c.numbers} main />;
}

function CaseSlide({ ctx, no, caseNo, c, card }: { ctx: DeckCtx; no: number; caseNo: number; c: PortfolioCase; card?: Experience }) {
  // 그림이 숫자 카드면 아래 숫자 줄을 또 그리지 않는다
  const drewNumbers = !(c.visual === 'beforeAfter' && c.after.value) && !((c.visual === 'steps' || c.visual === 'items') && c.steps.length);
  const meta = card ? [card.org, card.period].filter(Boolean).join(' · ') : '';
  return (
    <Slide
      ctx={ctx}
      no={no}
      className="pf-case"
      kicker={
        <>
          CASE {String(caseNo).padStart(2, '0')}
          {meta && <span className="pf-kick-meta">{meta}</span>}
        </>
      }
      title={c.title}
    >
      {c.context && <p className="pf-lead">{c.context}</p>}
      <CaseVisual c={c} />
      {!drewNumbers && <BigNumbers items={c.numbers} />}
      {ctx.company && c.atCompany && (
        <p className="pf-at">
          <b>{ctx.company}에서</b>
          {c.atCompany}
        </p>
      )}
    </Slide>
  );
}

interface ProfileRow {
  period: string;
  org: string;
  duties: string;
}

/** 프로필: 왼쪽 경력 연표, 오른쪽 학력과 자격 */
function ProfileSlide({ ctx, no, rows, p }: { ctx: DeckCtx; no: number; rows: ProfileRow[]; p: Profile }) {
  const schools = (p.resumeInfo?.education ?? []).filter((e) => e.school.trim());
  const certs = p.certifications ?? [];
  if (!rows.length && !schools.length && !certs.length) return null;
  return (
    <Slide ctx={ctx} no={no} kicker="프로필" title="경력과 자격">
      <div className="pf-profile">
        <div className="pf-career">
          {rows.map((r) => (
            <div key={r.org} className="pf-career-row">
              <span className="pf-career-when">{r.period}</span>
              <strong>{r.org}</strong>
              {r.duties && <span className="pf-career-do">{r.duties}</span>}
            </div>
          ))}
        </div>
        <div className="pf-side">
          {schools.length > 0 && (
            <div>
              <h3>학력</h3>
              {schools.map((e) => (
                <p key={e.id}>{[e.school, e.major].filter(Boolean).join(' ')}</p>
              ))}
            </div>
          )}
          {certs.length > 0 && (
            <div>
              <h3>자격</h3>
              {certs.map((c) => (
                <p key={`${c.name}-${c.date}`}>{c.name}</p>
              ))}
            </div>
          )}
        </div>
      </div>
    </Slide>
  );
}

/** 경력 줄: AI가 정리한 것이 있으면 그것, 없으면 경험 목록에서 회사마다 맡은 범위나 제목 */
function profileRows(cards: Experience[], drafted: PortfolioDraft['profile'] | undefined): ProfileRow[] {
  const periodOf = (org: string) => {
    const ps = cards.filter((c) => c.org.trim() === org && c.period.trim()).map((c) => c.period.trim());
    return [...new Set(ps)].join(', ');
  };
  if (drafted?.length) return drafted.map((r) => ({ org: r.org, period: periodOf(r.org), duties: r.duties.join(', ') }));
  return masterGroups({ experiences: cards }).map((g) => ({
    org: [g.org, g.roles[0]].filter(Boolean).join(' '),
    period: g.periods.join(', '),
    duties: g.items
      .map((i) => i.card.scope?.trim() || i.card.title)
      .slice(0, 3)
      .join(', '),
  }));
}

const PLAN_WHEN: Record<string, string> = { '3개월': '입사 – 3개월', '6개월': '3 – 6개월', '12개월': '6 – 12개월' };

function TailoredDeck({ goal, d, cards, name, profile }: { goal: Goal; d: PortfolioDraft; cards: Experience[]; name: string; profile: Profile }) {
  const ctx: DeckCtx = { name, foot: [name, [goal.company, goal.role].filter(Boolean).join(' ')].join(' · '), company: goal.company, url: goal.posting?.url };
  const h = d.headlines ?? { motive: '', tasks: '', plan: '' };
  const sentences = d.motive.text.split(/(?<=[.!?다])\s+/).filter(Boolean);
  // 앞쪽은 회사 이야기, 마지막 문장은 굵게(내가 해 온 일과 잇는 문장)
  const lastLine = sentences.length > 1 ? sentences[sentences.length - 1] : '';
  const firstLines = lastLine ? sentences.slice(0, -1).join(' ') : d.motive.text;
  const rows = profileRows(cards, d.profile);
  let no = 1;
  const slides: React.ReactNode[] = [<Cover key="cover" ctx={ctx} kicker={goal.role ? `${goal.role} 지원 포트폴리오` : '지원 포트폴리오'} claim={d.claim} numbers={d.keyNumbers} />];
  if (d.motive.text || d.motive.facts.length) {
    slides.push(
      <Slide key="why" ctx={ctx} no={++no} kicker="지원동기" title={h.motive || `${goal.company}에 지원하는 이유`}>
        <div className={`pf-why ${d.motive.facts.length ? '' : 'is-solo'}`}>
          <div className="pf-why-text">
            <p>{firstLines}</p>
            {lastLine && (
              <p>
                <b>{lastLine}</b>
              </p>
            )}
          </div>
          <BigNumbers items={d.motive.facts} stack />
        </div>
        {d.motive.facts.length > 0 && <p className="pf-source">출처: {[...new Set(d.motive.facts.map((f) => f.source))].join(', ')}</p>}
      </Slide>,
    );
  }
  if (d.tasks.length) {
    slides.push(
      <Slide key="role" ctx={ctx} no={++no} kicker="직무 이해" title={h.tasks || `${goal.role || '이 직무'}가 하는 일`}>
        <div className="pf-tasks" style={{ '--n': d.tasks.length } as CSSProperties}>
          {d.tasks.map((t, i) => (
            <div className="pf-task" key={t.task}>
              <span className="pf-task-no">{String(i + 1).padStart(2, '0')}</span>
              <h3>{t.task}</h3>
              <p>{t.mine}</p>
              {t.number && <strong>{t.number}</strong>}
            </div>
          ))}
        </div>
      </Slide>,
    );
  }
  const prof = <ProfileSlide key="profile" ctx={ctx} no={no + 1} rows={rows} p={profile} />;
  if (rows.length || profile.resumeInfo?.education?.length || profile.certifications?.length) {
    no++;
    slides.push(prof);
  }
  d.cases.forEach((c, i) => slides.push(<CaseSlide key={`case-${c.cardId}-${i}`} ctx={ctx} no={++no} caseNo={i + 1} c={c} card={caseCard(cards, c.cardId)} />));
  if (d.plan.length) {
    slides.push(
      <Slide key="plan" ctx={ctx} no={++no} kicker="입사 후 계획" title={h.plan || '입사 후 1년, 이렇게 일하겠습니다'}>
        <div className="pf-plan" style={{ '--n': d.plan.length } as CSSProperties}>
          {d.plan.map((p) => (
            <div key={p.when}>
              <span className="pf-plan-when">{PLAN_WHEN[p.when] ?? p.when}</span>
              {p.title && <h3>{p.title}</h3>}
              <p>{p.text}</p>
            </div>
          ))}
        </div>
      </Slide>,
    );
  }
  slides.push(<Closing key="end" ctx={ctx} line={d.closing || d.claim} />);
  return <>{slides}</>;
}

function Closing({ ctx, line }: { ctx: DeckCtx; line: string }) {
  return (
    <section className="pf-sheet pf-closing">
      <div className="pf-s">
        <div className="pf-closing-main">
          <h1 className="pf-claim">{line}</h1>
          <span className="pf-closing-bar" />
          <p className="pf-closing-thanks">감사합니다</p>
        </div>
        <p className="pf-cover-name">{ctx.name}</p>
      </div>
    </section>
  );
}

/** 마스터 포트폴리오 덱: 표지, 프로필, 사례, 마무리. 회사 자리는 비운다 */
function MasterDeck({ d, cards, profile, name }: { d: MasterPortfolioDraft; cards: Experience[]; profile: Profile; name: string }) {
  const roles = profile.desiredRoles.join(', ');
  const ctx: DeckCtx = { name, foot: [name, '마스터 포트폴리오'].join(' · ') };
  const rows = profileRows(cards, d.profile);
  const hasProfile = rows.length > 0 || !!profile.resumeInfo?.education?.length || !!profile.certifications?.length;
  const first = hasProfile ? 3 : 2;
  return (
    <>
      <Cover ctx={ctx} kicker={roles ? `${roles} 지원자` : '포트폴리오'} claim={d.claim || name} numbers={d.keyNumbers} />
      {hasProfile && <ProfileSlide ctx={ctx} no={2} rows={rows} p={profile} />}
      {d.cases.map((c, i) => (
        <CaseSlide key={`${c.cardId}-${i}`} ctx={ctx} no={first + i} caseNo={i + 1} c={{ ...c, atCompany: '' }} card={caseCard(cards, c.cardId)} />
      ))}
      <Closing ctx={ctx} line={d.claim || name} />
    </>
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
      j.setProfile((prev) => ({ ...prev, masterPortfolio: { draft, updatedAt: at }, updatedAt: at }));
    });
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
          {d ? (
            <div className="pf-deck" ref={ref}>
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
      const draft = await api.portfolio({ provider: settings.provider, ...portfolioArgs(goal, j.cards) }, signal);
      update({ portfolio: { draft, updatedAt: new Date().toISOString() } });
    });
  return (
    <div className="page pf-page">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <div className="section-head">
        <h1>{goal.company} 맞춤 포트폴리오</h1>
        {d && (
          <button className="btn btn--ghost btn--sm" onClick={() => savePdf(ref.current, `${name}_${goal.company}_포트폴리오`)}>
            <Download size={15} /> PDF로 저장
          </button>
        )}
      </div>
      <p className="muted">마스터 포트폴리오에서 이 공고에 맞는 경험을 골라, 공고가 보는 순서로 다시 묶어요. 내 경험에 없는 숫자는 넣지 않아요.</p>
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
          <InlineWaiting text="경험을 사례로 나누고 공고 순서로 놓고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
        ) : (
          <>
            <button className="btn btn--primary" onClick={start}>
              <Sparkles size={16} /> 이 공고에 맞춰 만들기
            </button>
            {!goal.research && <p className="small muted">회사 알아보기가 끝나면 지원동기에 회사 숫자도 넣어 드려요.</p>}
          </>
        )
      ) : (
        <>
          <div className={`pf-deck${brandStyle(d) ? ' is-brand' : ''}`} ref={ref} style={brandStyle(d)}>
            <TailoredDeck goal={goal} d={d} cards={j.cards} name={name} profile={j.profile} />
          </div>
          <div className="cf-again">
            {busy ? (
              <InlineWaiting text="다시 만들고 있어요." onCancel={() => cancel()} />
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
