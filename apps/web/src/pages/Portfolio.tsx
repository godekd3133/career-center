import { ArrowLeft, ArrowRight, Download, FileStack, PenLine, RotateCcw, Sparkles } from 'lucide-react';
import { useRef, type CSSProperties } from 'react';
import { brandPalette, caseCard, commonLayout, currentResumeInfo, docForLayout, masterGroups, masterHeadline, masterPortfolioArgs, portfolioArgs, type Experience, type Goal, type PortfolioCase, type PortfolioDraft, type Profile } from '@cc/core';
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

function CaseSheet({ c, no, card, company }: { c: PortfolioCase; no: number; card?: Experience; company?: string }) {
  return (
    <section className="pf-sheet pf-case">
      <p className="pf-case-k">
        CASE {String(no).padStart(2, '0')}
        {card && <span className="muted"> {[card.org, card.period].filter(Boolean).join(', ')}</span>}
      </p>
      <h2 className="pf-case-title">{c.title}</h2>
      <CaseVisual c={c} />
      {c.note && <p className="pf-note">{c.note}</p>}
      {company && c.atCompany && (
        <p className="pf-at">
          <strong>{company}에서</strong> {c.atCompany}
        </p>
      )}
    </section>
  );
}

function KeyNumbers({ d }: { d: PortfolioDraft }) {
  if (!d.keyNumbers.length) return null;
  return (
    <div className="pf-nums">
      {d.keyNumbers.map((n) => (
        <div key={`${n.value}-${n.label}`} className="pf-num">
          <strong>{n.value}</strong>
          <span>{n.label}</span>
        </div>
      ))}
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
      j.setProfile((prev) => ({ ...prev, masterPortfolio: { draft, updatedAt: at }, updatedAt: at }));
    });
  const profileSheet = (
    <>
          {(schools.length > 0 || certs.length > 0) && (
            <section className="pf-sheet">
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
              <section className="pf-sheet pf-cover">
                <p className="pf-cover-role">{roles ? `${roles} 지원자` : '지원자'}</p>
                <h2 className="pf-claim">{d.claim || name}</h2>
                <KeyNumbers d={d} />
                <p className="pf-foot">{name}</p>
              </section>
              {profileSheet}
              {d.cases.map((c, i) => (
                <CaseSheet key={`${c.cardId}-${i}`} c={c} no={i + 1} card={caseCard(j.cards, c.cardId)} />
              ))}
            </div>
          ) : (
            <div className="pf-deck" ref={ref}>
              <section className="pf-sheet pf-cover">
                <p className="pf-cover-role">{roles ? `${roles} 지원자` : '지원자'}</p>
                <h2 className="pf-claim">{name}</h2>
                {headline && <p className="pf-cover-line">{headline}</p>}
              </section>
              {profileSheet}
          {groups.map((g, gi) => (
            <section className="pf-sheet" key={g.org}>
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

function CaseVisual({ c }: { c: PortfolioCase }) {
  if (c.visual === 'beforeAfter' && c.after.value) {
    return (
      <div className="pf-ba">
        <div className="pf-ba-side">
          <span className="pf-ba-k">이전</span>
          <strong className="pf-ba-num muted">{c.before.value}</strong>
          <span className="small">{c.before.label}</span>
        </div>
        <ArrowRight size={28} className="pf-ba-arrow" aria-label="에서" />
        <div className="pf-ba-side on">
          <span className="pf-ba-k">이후</span>
          <strong className="pf-ba-num">{c.after.value}</strong>
          <span className="small">{c.after.label}</span>
        </div>
      </div>
    );
  }
  if (c.visual === 'steps' && c.steps.length) {
    return (
      <ol className="pf-steps">
        {c.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    );
  }
  if (c.numbers.length) {
    return (
      <div className="pf-nums">
        {c.numbers.map((n) => (
          <div key={`${n.value}-${n.label}`} className="pf-num">
            <strong>{n.value}</strong>
            <span>{n.label}</span>
          </div>
        ))}
      </div>
    );
  }
  return null;
}

function TailoredDeck({ goal, d, cards, name }: { goal: Goal; d: PortfolioDraft; cards: Experience[]; name: string }) {
  return (
    <>
      <section className="pf-sheet pf-cover pf-cover--goal">
        <div className="pf-cover-head">
          <CompanyMark company={goal.company} url={goal.posting?.url} size={40} />
          <p className="pf-cover-co">{goal.company}</p>
        </div>
        <p className="pf-cover-role">{goal.role ? `${goal.role} 지원 포트폴리오` : '지원 포트폴리오'}</p>
        <h2 className="pf-claim">{d.claim}</h2>
        <KeyNumbers d={d} />
        <p className="pf-foot">{name}</p>
      </section>
      {(d.motive.text || d.motive.facts.length > 0) && (
        <section className="pf-sheet">
          <h2 className="pf-h">지원동기</h2>
          {d.motive.facts.length > 0 && (
            <div className="pf-nums">
              {d.motive.facts.map((f) => (
                <div key={`${f.value}-${f.label}`} className="pf-num">
                  <strong>{f.value}</strong>
                  <span>{f.label}</span>
                </div>
              ))}
            </div>
          )}
          <p className="pf-body">{d.motive.text}</p>
          {d.motive.facts.length > 0 && <p className="pf-source">출처: {[...new Set(d.motive.facts.map((f) => f.source))].join(' | ')}</p>}
        </section>
      )}
      {d.tasks.length > 0 && (
        <section className="pf-sheet">
          <h2 className="pf-h">이 직무가 하는 일</h2>
          <div className="pf-tasks">
            {d.tasks.map((t) => (
              <div className="pf-task" key={t.task}>
                <strong>{t.task}</strong>
                <p>{t.mine}</p>
                {t.number && <span className="pf-task-num">{t.number}</span>}
              </div>
            ))}
          </div>
        </section>
      )}
      {d.requirements.length > 0 && (
        <section className="pf-sheet">
          <h2 className="pf-h">직무 적합도</h2>
          <table className="pf-table">
            <thead>
              <tr>
                <th>구분</th>
                <th>직무 요구</th>
                <th>나의 경험</th>
                <th>사례</th>
              </tr>
            </thead>
            <tbody>
              {d.requirements.map((r) => (
                <tr key={`${r.kind}-${r.need}`}>
                  <td className="nowrap">{r.kind}</td>
                  <td>{r.need}</td>
                  <td>{r.mine || <span className="muted">채울 경험이 필요해요</span>}</td>
                  <td className="nowrap">{r.caseNo ? `CASE ${String(r.caseNo).padStart(2, '0')}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {d.cases.map((c, i) => (
        <CaseSheet key={`${c.cardId}-${i}`} c={c} no={i + 1} card={caseCard(cards, c.cardId)} company={goal.company} />
      ))}
      {d.plan.length > 0 && (
        <section className="pf-sheet">
          <h2 className="pf-h">입사 후 1년</h2>
          <ol className="pf-plan">
            {d.plan.map((p) => (
              <li key={p.when}>
                <strong>{p.when}</strong>
                <p>{p.text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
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
            <TailoredDeck goal={goal} d={d} cards={j.cards} name={name} />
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
