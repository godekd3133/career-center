import { DocJourneyBar } from '../components/DocJourneyBar.tsx';
import { ArrowDown, ArrowLeft, ArrowUp, Camera, Check, Download, FilePenLine, FileText, Mic, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  commonLayout,
  currentResumeInfo,
  docForLayout,
  dropDraft,
  goalDraft,
  inResume,
  layoutFor,
  orderChanged,
  recordVersion,
  suggestExperienceOrder,
  upsertDraft,
  versionsOf,
  versionTitle,
  RESUME_ACCENTS,
  RESUME_SECTION_LABEL,
  RESUME_TEMPLATES,
  toggleResume,
  type Experience,
  type Goal,
  type ResumeDoc,
  type ResumeInfo,
  type ResumeLayout,
  type ResumeTemplateId,
  type ResumeVersion,
} from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { uid } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';
import { ResumeSheet } from '../components/resume/ResumeSheet.tsx';
import { saveResumeDocx, saveResumePdf } from '../lib/resumeExport.ts';
import { go } from '../lib/router.ts';
import { CopyToGoal, monthDay, VersionList } from '../components/resume/ResumeVersions.tsx';
import './resumeDesign.css';

const SHEET_W = 720;

/** 증명사진을 작게 줄인다 (프로필에 함께 저장되니 가볍게) */
async function shrinkPhoto(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 360 / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** 이력서 한 장을 칸 폭에 맞게 줄여 보여 준다. clip이면 첫 쪽(A4 비율)만 */
function ScaledSheet({ doc, template, accent, clip, sheetId, leadNumbers }: { doc: ResumeDoc; template: ResumeTemplateId; accent: string; clip?: boolean; sheetId?: string; leadNumbers?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      setScale(box.current.clientWidth / SHEET_W);
      setHeight(inner.current.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);
  const shown = clip ? (SHEET_W * 297) / 210 : height;
  return (
    <div ref={box} className={`rd-scaled ${clip ? 'rd-clip' : ''}`} style={{ height: scale ? shown * scale : undefined }}>
      <div ref={inner} style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: SHEET_W, visibility: scale ? 'visible' : 'hidden' }} aria-hidden={clip}>
        <ResumeSheet doc={doc} template={template} accent={accent} id={sheetId} leadNumbers={leadNumbers} />
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="rd-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

/**
 * 이력서 디자인 (#/me/resume). 템플릿 9개 중 하나를 고르고, 내 정보와 경험 카드로 채운 이력서를 PDF나 Word로 받는다.
 * 내용은 내가 적은 것만 들어가고, AI가 새로 쓰지 않는다.
 * 회사를 고르면 (#/me/resume/<목표 id>) 순서와 템플릿을 그 회사에만 바꾸고, 받거나 지원하면 그 버전이 남는다 (resumeVersion.ts).
 * 남긴 버전은 #/me/resume/<목표 id>/<버전 id>로 다시 연다.
 */
export function ResumeDesignPage({ goalId, versionId }: { goalId?: string; versionId?: string }) {
  const j = useJourney();
  const p = j.profile;
  const goal = goalId ? j.goals.find((g) => g.id === goalId) : undefined;
  const version = versionId ? (p.resumeVersions ?? []).find((v) => v.id === versionId && v.doc) : undefined;
  const info: ResumeInfo = useMemo(() => currentResumeInfo(p), [p.resumeInfo, p.desiredRoles, p.motivation]);
  const layout: ResumeLayout = useMemo(() => (goal ? layoutFor(p, goal.id) : commonLayout(p, info)), [p, info, goal?.id]);
  const draft = goal ? goalDraft(p.resumeVersions, goal.id) : undefined;
  const doc = useMemo(() => docForLayout(p, layout, info), [p, info, layout]);
  const set = (patch: Partial<ResumeInfo>) => j.setProfile((prev) => ({ ...prev, resumeInfo: { ...(prev.resumeInfo ?? info), ...patch }, updatedAt: new Date().toISOString() }));
  /** 템플릿, 색, 섹션, 경험 순서. 회사를 골랐으면 그 회사용으로만 바꾼다 */
  const setLayout = (patch: Partial<ResumeLayout>) => {
    const at = new Date().toISOString();
    if (goal) j.setProfile((prev) => ({ ...prev, resumeVersions: upsertDraft(prev.resumeVersions, goal, { ...layoutFor(prev, goal.id), ...patch }, at), updatedAt: at }));
    else {
      const { experienceIds: _ids, ...rest } = patch;
      set(rest);
    }
  };
  const tpl = RESUME_TEMPLATES.find((t) => t.id === layout.template) ?? RESUME_TEMPLATES[0];
  const photoRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const docKind = layout.template === 'career' ? '경력기술서' : '이력서';
  const fileName = `${p.name || '이력서'}_${docKind}_${goal ? goal.company : tpl.name}`.replace(/[\\/:*?"<>|\s]+/g, '_');
  const activeGoals = j.goals.filter((g) => !g.archivedAt || g.id === goalId);

  // 템플릿을 바꾸면 미리보기로 눈을 옮긴다 (좁은 화면에서는 아래에 있어서)
  const preview = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (window.innerWidth < 900) preview.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [layout.template]);

  // 좁은 화면에서 미리보기 아래 저장 버튼이 화면 밖으로 나가면, 탭 위에 작은 저장 버튼을 띄운다
  const actions = useRef<HTMLDivElement>(null);
  const [actionsOut, setActionsOut] = useState(false);
  useEffect(() => {
    const el = actions.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setActionsOut(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  /** 회사를 골랐으면 받은 순간의 내용을 그 회사 버전으로 남긴다 */
  const remember = (how: 'pdf' | 'word'): string => {
    if (!goal) return '';
    const at = new Date().toISOString();
    let created = false;
    j.setProfile((prev) => {
      const r = recordVersion(prev.resumeVersions, { p: prev, goal, layout: layoutFor(prev, goal.id), how, at, id: uid() });
      created = r.created;
      return { ...prev, resumeVersions: r.list, updatedAt: at };
    });
    return created ? `${goal.company}용 버전으로 남겼어요` : `${goal.company}용 버전과 같아서 날짜만 고쳤어요`;
  };
  const savePdf = async () => {
    const el = document.getElementById('rd-sheet');
    if (!el) return;
    setSaving(true);
    try {
      const r = await saveResumePdf(el, fileName, `${p.name} ${docKind}`);
      if (r === 'failed') return toast('PDF를 만들지 못했어요', '잠시 후 다시 해 주세요');
      if (r === 'cancelled') return;
      const kept = version ? '' : remember('pdf');
      if (r === 'printed') toast('인쇄 창을 열었어요', kept ? `대상에서 "PDF로 저장"을 고르면 돼요. ${kept}` : '대상에서 "PDF로 저장"을 고르면 돼요');
      else if (kept) toast('PDF로 저장했어요', kept);
    } finally {
      setSaving(false);
    }
  };
  const saveWord = async () => {
    const r = await saveResumeDocx(doc, layout.template, fileName, layout.leadNumbers);
    if (r !== 'shared' && r !== 'downloaded') return;
    const kept = version ? '' : remember('word');
    const plain = layout.template === 'standard' || layout.template === 'simple' || layout.template === 'career';
    toast('Word 파일로 저장했어요', kept || (plain ? '열어서 바로 고칠 수 있어요' : '꾸민 모양은 PDF로 받을 수 있어요'));
  };
  const move = (i: number, d: -1 | 1) => {
    const s = [...layout.sections];
    const k = i + d;
    if (k < 0 || k >= s.length) return;
    [s[i], s[k]] = [s[k], s[i]];
    setLayout({ sections: s });
  };
  const empty = !doc.sections.length;
  // 한 화면에 다 늘어놓지 않고 셋으로 나눠 본다: 모양 고르고 받기, 내용 고치기, 칸 순서. 넓은 화면은 미리보기가 늘 옆에 있다
  const [pane, setPane] = useState<'look' | 'content' | 'order'>(() => (empty ? 'content' : 'look'));
  const versions = versionsOf(p.resumeVersions, goal?.id);

  // 남긴 버전 다시 열기: 낸 때 내용 그대로 보여 주고, 다시 받거나 이 순서로 다시 고칠 수 있다
  if (version) return <VersionView version={version} photo={info.photo} />;

  return (
    <div className="page resume-design">
      <a href={goal ? `#/goal/${goal.id}` : '#/me'} className="back small">
        <ArrowLeft size={16} /> {goal ? goal.company : '나'}
      </a>
      <h1>이력서 디자인</h1>
      <p className="muted">자유 양식으로 낼 때 쓰는 이력서와 경력기술서예요. 템플릿을 고르면 내 정보와 경험 카드로 채워져요. 내가 적지 않은 내용은 넣지 않아요.</p>
      {!goal && <DocJourneyBar here="common" />}

      {activeGoals.length > 0 && (
        <section className="card rd-card rd-for">
          <h2>어느 회사에 낼 거예요?</h2>
          <div className="chips" role="radiogroup" aria-label="낼 회사">
            <button role="radio" aria-checked={!goal} className={`chip ${!goal ? 'selected' : ''}`} onClick={() => go('me/resume')}>
              공통
            </button>
            {activeGoals.map((g) => (
              <button key={g.id} role="radio" aria-checked={goal?.id === g.id} className={`chip ${goal?.id === g.id ? 'selected' : ''}`} onClick={() => go(`me/resume/${g.id}`)}>
                {g.company}
              </button>
            ))}
          </div>
          <p className="small muted">
            {goal
              ? `여기서 바꾼 템플릿과 경험 순서는 ${goal.company}용에만 들어가요. PDF나 Word로 받거나 지원했다고 표시하면 그때 모습이 남아요.`
              : '회사를 고르면 그 회사 공고에 맞춰 경험 순서를 바꾸고, 어떤 버전을 냈는지 남겨 둘 수 있어요.'}
          </p>
          {goal && (
            <a className="link-btn small" href={`#/goal/${goal.id}/tailor/resume`}>
              {goal.tailoredResume ? `${goal.company} 공고에 맞춰 고친 이력서 줄 보기` : `${goal.company} 공고에 맞춰 이력서 줄 고치기`}
            </a>
          )}
          {goal && draft && (
            <button
              className="link-btn small"
              onClick={() => j.setProfile((prev) => ({ ...prev, resumeVersions: dropDraft(prev.resumeVersions, goal.id), updatedAt: new Date().toISOString() }))}
            >
              공통 이력서 모양으로 되돌리기
            </button>
          )}
        </section>
      )}

      <div className="seg seg--wide rd-panes" role="tablist" aria-label="이력서 고치기 묶음">
        {(
          [
            ['look', '모양과 저장'],
            ['content', '내용 고치기'],
            ['order', '칸 순서'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={pane === k} className={pane === k ? 'on' : ''} onClick={() => setPane(k)}>
            {label}
          </button>
        ))}
      </div>

      {pane === 'look' && (
      <div className="rd-templates" role="radiogroup" aria-label="템플릿">
        {RESUME_TEMPLATES.map((t) => (
          <button key={t.id} role="radio" aria-label={`${t.name}, ${t.desc}`} aria-checked={layout.template === t.id} className={`rd-tpl ${layout.template === t.id ? 'on' : ''}`} onClick={() => setLayout({ template: t.id })}>
            <ScaledSheet doc={doc} template={t.id} accent={layout.accent} clip leadNumbers={layout.leadNumbers} />
            <span className="rd-tpl-name">
              {layout.template === t.id && <Check size={14} />} {t.name}
            </span>
            <span className="rd-tpl-desc">{t.desc}</span>
          </button>
        ))}
      </div>
      )}

      <div className={`rd-layout rd-pane-${pane}`}>
        <div className="rd-edit">
          {pane === 'content' && !goal && (
            <a className="card rd-card rd-ask" href="#/start/resume">
              <FilePenLine size={20} aria-hidden />
              <span>
                <strong>질문에 답하며 채우기</strong>
                <span className="small muted">학력, 경험, 기술을 하나씩 물어보고 아래 칸에 넣어 드려요.</span>
              </span>
            </a>
          )}
          {pane === 'look' && tpl.color && (
            <section className="card rd-card">
              <h2>색</h2>
              <div className="rd-swatches" role="radiogroup" aria-label="색">
                {RESUME_ACCENTS.map((c) => (
                  <button key={c} role="radio" aria-checked={layout.accent === c} aria-label={`색 ${c}`} className={`rd-swatch ${layout.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setLayout({ accent: c })} />
                ))}
              </div>
            </section>
          )}

          {pane === 'content' && (
          <>
          <section className="card rd-card">
            <h2>기본 정보</h2>
            <div className="rd-grid">
              <Field label="이름">
                <input value={p.name} onChange={(e) => j.setProfile((prev) => ({ ...prev, name: e.target.value, updatedAt: new Date().toISOString() }))} />
              </Field>
              <Field label="지원 분야">
                <input value={info.headline} placeholder="데이터 분석가" onChange={(e) => set({ headline: e.target.value })} />
              </Field>
              <Field label="연락처">
                <input value={info.phone} inputMode="tel" placeholder="010-0000-0000" onChange={(e) => set({ phone: e.target.value })} />
              </Field>
              <Field label="이메일">
                <input value={info.email} inputMode="email" placeholder="me@example.com" onChange={(e) => set({ email: e.target.value })} />
              </Field>
              <Field label="링크 (포트폴리오, GitHub)">
                <input value={info.link} inputMode="url" onChange={(e) => set({ link: e.target.value })} />
              </Field>
              <Field label="주소 (선택)">
                <input value={info.address} placeholder="서울시 마포구" onChange={(e) => set({ address: e.target.value })} />
              </Field>
              <Field label="생년월일 (선택)">
                <input value={info.birth} placeholder="2000.01.01" onChange={(e) => set({ birth: e.target.value })} />
              </Field>
            </div>
            <div className="row rd-photo-row">
              {info.photo && <img className="rd-photo" src={info.photo} alt="증명사진" />}
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (!f) return;
                  try {
                    set({ photo: await shrinkPhoto(f) });
                  } catch {
                    toast('사진을 읽지 못했어요', 'JPG나 PNG 사진으로 다시 넣어 주세요');
                  }
                }}
              />
              <button className="btn btn--ghost btn--sm" onClick={() => photoRef.current?.click()}>
                <Camera size={15} /> {info.photo ? '사진 바꾸기' : '증명사진 넣기 (선택)'}
              </button>
              {info.photo && (
                <button className="link-btn small" onClick={() => set({ photo: undefined })}>
                  사진 빼기
                </button>
              )}
            </div>
          </section>

          <section className="card rd-card">
            <h2>{layout.template === 'career' ? '경력 요약' : '자기소개'}</h2>
            <textarea rows={5} value={info.intro} placeholder="나를 두세 문장으로 소개해 주세요" onChange={(e) => set({ intro: e.target.value })} aria-label="자기소개" />
          </section>

          <section className="card rd-card">
            <h2>학력</h2>
            {info.education.map((e, i) => (
              <div key={e.id} className="rd-edu">
                <div className="rd-grid">
                  <Field label="학교">
                    <input value={e.school} onChange={(ev) => set({ education: info.education.map((x, k) => (k === i ? { ...x, school: ev.target.value } : x)) })} />
                  </Field>
                  <Field label="전공">
                    <input value={e.major} onChange={(ev) => set({ education: info.education.map((x, k) => (k === i ? { ...x, major: ev.target.value } : x)) })} />
                  </Field>
                  <Field label="기간">
                    <input value={e.period} placeholder="2019.03~2025.02" onChange={(ev) => set({ education: info.education.map((x, k) => (k === i ? { ...x, period: ev.target.value } : x)) })} />
                  </Field>
                  <Field label="비고 (학점, 졸업 여부)">
                    <input value={e.note} onChange={(ev) => set({ education: info.education.map((x, k) => (k === i ? { ...x, note: ev.target.value } : x)) })} />
                  </Field>
                </div>
                <button className="link-btn small" onClick={() => set({ education: info.education.filter((_, k) => k !== i) })}>
                  <X size={13} /> 이 학력 빼기
                </button>
              </div>
            ))}
            <button className="btn btn--ghost btn--sm" onClick={() => set({ education: [...info.education, { id: uid(), school: '', major: '', period: '', note: '' }] })}>
              <Plus size={15} /> 학력 넣기
            </button>
          </section>

          {goal ? (
            <GoalExperienceOrder goal={goal} layout={layout} setLayout={setLayout} career={layout.template === 'career'} />
          ) : (
            <section className="card rd-card">
              <h2>넣을 경험</h2>
              {j.cards.length ? (
                <>
                  <p className="small muted">하나도 고르지 않으면 경험 카드가 전부 들어가요.</p>
                  <div className="chips">
                    {j.cards.map((c) => (
                      <button key={c.id} className={`chip ${inResume(p, 'experience', c.id) ? 'selected' : ''}`} onClick={() => j.setProfile(toggleResume(p, 'experience', c.id))}>
                        {c.title}
                        {c.origin === 'discovery' && <span className="rd-from-chat"> 대화로 채움</span>}
                      </button>
                    ))}
                  </div>
                  <p className="small muted">
                    <a href="#/me/discover">대화로 더 채우기</a>에서 만든 경험은 여기 바로 들어가요.
                  </p>
                  {layout.template === 'career' && <RoleInputs ids={layout.experienceIds} />}
                </>
              ) : (
                <p className="small muted">
                  아직 경험 카드가 없어요. <a href="#/me/discover">대화로 경험 찾기</a>를 하면 여기 채워져요.
                </p>
              )}
              {(p.certifications?.length ?? 0) > 0 && (
                <>
                  <h3 className="rd-sub">자격증</h3>
                  <div className="chips">
                    {p.certifications!.map((c) => (
                      <button key={`${c.name}-${c.date}`} className={`chip ${inResume(p, 'cert', c.name) ? 'selected' : ''}`} onClick={() => j.setProfile(toggleResume(p, 'cert', c.name))}>
                        {c.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <LeadNumbersToggle on={layout.leadNumbers} onChange={(leadNumbers) => setLayout({ leadNumbers })} />
              <p className="small muted">
                경험 내용은 <a href="#/me/cards">경험 카드</a>에서, 기술과 강점은 <a href="#/me/profile">내 정보와 서류</a>에서 고칠 수 있어요.
              </p>
            </section>
          )}
          </>
          )}

          {pane === 'order' && (
          <section className="card rd-card">
            <h2>순서와 칸</h2>
            <ul className="rd-sections">
              {layout.sections.map((s, i) => (
                <li key={s.key} className={s.on ? '' : 'off'}>
                  <label className="toggle">
                    <input type="checkbox" checked={s.on} onChange={() => setLayout({ sections: layout.sections.map((x, k) => (k === i ? { ...x, on: !x.on } : x)) })} />
                    {RESUME_SECTION_LABEL[s.key]}
                  </label>
                  {layout.template === 'free' && (
                    <button className={`rd-wide ${s.wide ? 'on' : ''}`} aria-pressed={s.wide} onClick={() => setLayout({ sections: layout.sections.map((x, k) => (k === i ? { ...x, wide: !x.wide } : x)) })}>
                      {s.wide ? '넓게' : '반 칸'}
                    </button>
                  )}
                  <span className="row">
                    <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${RESUME_SECTION_LABEL[s.key]} 위로`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp size={15} />
                    </button>
                    <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${RESUME_SECTION_LABEL[s.key]} 아래로`} disabled={i === layout.sections.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown size={15} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {layout.template === 'free' ? <p className="small muted">자유 구성은 칸마다 넓게(한 줄)나 반 칸(두 줄로 나란히)을 고를 수 있어요.</p> : <p className="small muted">켜 둔 섹션도 내용이 없으면 이력서에 나오지 않아요.</p>}
          </section>
          )}
        </div>

        <div className="rd-preview" ref={preview}>
          <div className="rd-preview-head">
            <strong>{tpl.name}</strong>
            <span className="muted small">{tpl.desc}</span>
          </div>
          {empty && <p className="small muted">아직 들어갈 내용이 없어요. 자기소개나 경험 카드를 채워 주세요.</p>}
          <div className="rd-paper">
            <ScaledSheet doc={doc} template={layout.template} accent={layout.accent} sheetId="rd-sheet" leadNumbers={layout.leadNumbers} />
          </div>
          <div className="rd-actions" ref={actions}>
            <button className="btn btn--primary" disabled={saving} onClick={() => void savePdf()}>
              <Download size={16} /> PDF로 저장
            </button>
            <button className="btn btn--ghost" onClick={() => void saveWord()}>
              <FileText size={16} /> Word로 받기
            </button>
          </div>
          {actionsOut && (
            <button className="btn btn--primary btn--sm rd-float" disabled={saving} onClick={() => void savePdf()}>
              <Download size={15} /> PDF로 저장
            </button>
          )}
          {layout.template !== 'standard' && layout.template !== 'simple' && layout.template !== 'career' && <p className="small muted">Word는 고치기 쉬운 단순한 모양으로 받아져요. 꾸민 모양 그대로는 PDF로 받아 주세요.</p>}
          {goal && <GoalNext goal={goal} />}
          {versions.length > 0 && (
            <section className="card rd-card">
              <h2>{goal ? `${goal.company}에 남긴 버전` : '회사마다 남긴 버전'}</h2>
              <VersionList versions={goal ? versions : versions.slice(0, 8)} />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** 회사용 이력서 다음 걸음: 자소서가 없으면 자소서 쓰기, 있으면 이 서류로 면접 연습 */
function GoalNext({ goal }: { goal: Goal }) {
  const written = (goal.formRewrite?.items ?? []).some((it) => it.text.trim());
  return (
    <section className="card rd-card rd-next">
      <h2>{written ? '이 서류로 면접 준비하기' : '자기소개서도 함께 쓰기'}</h2>
      <p className="small muted">
        {written ? `이력서와 ${goal.company} 자소서에 쓴 문장으로 면접관이 물어볼 질문을 받아요.` : `고른 경험으로 ${goal.company} 자소서를 써 드려요. 받은 양식이 있으면 문항마다 맞춰요.`}
      </p>
      <div className="row">
        {written ? (
          <a className="btn btn--sm" href={goal.research ? `#/goal/${goal.id}/practice/doc` : `#/goal/${goal.id}`}>
            <Mic size={15} /> 이 서류로 면접 연습하기
          </a>
        ) : (
          <a className="btn btn--sm" href={`#/goal/${goal.id}/form`}>
            <FilePenLine size={15} /> 자소서 쓰기
          </a>
        )}
      </div>
    </section>
  );
}

function LeadNumbersToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="toggle rd-lead">
      <input type="checkbox" checked={on} onChange={() => onChange(!on)} />
      <span>
        성과 숫자가 있는 줄을 앞으로
        <span className="small muted"> "전환율 12% 상승" 같은 줄이 경험마다 맨 위에 와요</span>
      </span>
    </label>
  );
}

/** 경력기술서의 역할 칸. 경험 카드에 함께 저장한다 */
function RoleInputs({ ids }: { ids: string[] }) {
  const j = useJourney();
  const cards = ids.map((id) => j.cards.find((c) => c.id === id)).filter((c): c is Experience => !!c);
  if (!cards.length) return null;
  return (
    <div className="rd-roles">
      <h3 className="rd-sub">맡은 역할</h3>
      {cards.map((c) => (
        <RoleInput key={c.id} card={c} />
      ))}
    </div>
  );
}

function RoleInput({ card }: { card: Experience }) {
  const j = useJourney();
  return (
    <Field label={card.title}>
      <input
        value={card.role ?? ''}
        placeholder="기획 리드, 3명 중 화면 설계 담당"
        onChange={(e) => {
          const role = e.target.value;
          j.setProfile((prev) => ({ ...prev, experiences: prev.experiences.map((x) => (x.id === card.id ? { ...x, role } : x)), updatedAt: new Date().toISOString() }));
        }}
      />
    </Field>
  );
}

/**
 * 회사용 경험 순서. 위아래로 옮기고, 빼고, 더 넣는다.
 * 공고에 가까운 순서 제안은 resumeOrder.ts가 하고, 넣을지는 사용자가 고른다.
 */
function GoalExperienceOrder({ goal, layout, setLayout, career }: { goal: Goal; layout: ResumeLayout; setLayout: (patch: Partial<ResumeLayout>) => void; career: boolean }) {
  const j = useJourney();
  const ids = layout.experienceIds.filter((id) => j.cards.some((c) => c.id === id));
  const included = ids.map((id) => j.cards.find((c) => c.id === id)!);
  const rest = j.cards.filter((c) => !ids.includes(c.id));
  const hints = suggestExperienceOrder(included, goal);
  const restHints = suggestExperienceOrder(rest, goal).filter((h) => h.score > 0);
  const reasonOf = (id: string) => hints.find((h) => h.id === id)?.reasons[0];
  const changed = orderChanged(ids, hints) && hints.some((h) => h.score > 0);
  const hasPosting = !!goal.postingText.trim();
  const moveCard = (i: number, d: -1 | 1) => {
    const next = [...ids];
    const k = i + d;
    if (k < 0 || k >= next.length) return;
    [next[i], next[k]] = [next[k], next[i]];
    setLayout({ experienceIds: next });
  };
  const titleOf = (id: string) => j.cards.find((c) => c.id === id)?.title ?? '';
  if (!j.cards.length)
    return (
      <section className="card rd-card">
        <h2>넣을 경험과 순서</h2>
        <p className="small muted">
          아직 경험 카드가 없어요. <a href="#/me/discover">대화로 경험 찾기</a>를 하면 여기 채워져요.
        </p>
      </section>
    );
  return (
    <section className="card rd-card">
      <h2>넣을 경험과 순서</h2>
      {changed && (
        <div className="rd-suggest">
          <div className="rd-suggest-head">
            <Sparkles size={16} />
            <strong>{goal.company} 공고에 가까운 순서</strong>
          </div>
          <ol>
            {hints.map((h) => (
              <li key={h.id}>
                <strong>{titleOf(h.id)}</strong>
                {h.reasons[0] && <span className="small muted">{h.reasons[0]}</span>}
              </li>
            ))}
          </ol>
          <button className="btn btn--primary btn--sm" onClick={() => setLayout({ experienceIds: hints.map((h) => h.id) })}>
            이 순서로 바꾸기
          </button>
        </div>
      )}
      {!hasPosting && <p className="small muted">공고 원문을 넣으면 자격요건과 우대사항에 가까운 경험을 위로 올리자고 알려 드려요.</p>}
      {included.length ? (
        <ul className="rd-sections rd-order">
          {included.map((c, i) => (
            <li key={c.id}>
              <span className="rd-order-text">
                <strong>{c.title}</strong>
                {reasonOf(c.id) && <span className="small muted">{reasonOf(c.id)}</span>}
              </span>
              <span className="row">
                <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${c.title} 위로`} disabled={i === 0} onClick={() => moveCard(i, -1)}>
                  <ArrowUp size={15} />
                </button>
                <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${c.title} 아래로`} disabled={i === included.length - 1} onClick={() => moveCard(i, 1)}>
                  <ArrowDown size={15} />
                </button>
                <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${c.title} 빼기`} onClick={() => setLayout({ experienceIds: ids.filter((x) => x !== c.id) })}>
                  <X size={15} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">넣은 경험이 없어요. 아래에서 골라 주세요.</p>
      )}
      {rest.length > 0 && (
        <>
          <h3 className="rd-sub">더 넣을 수 있는 경험</h3>
          <div className="chips">
            {[...restHints.map((h) => rest.find((c) => c.id === h.id)!), ...rest.filter((c) => !restHints.some((h) => h.id === c.id))].map((c) => (
              <button key={c.id} className="chip" onClick={() => setLayout({ experienceIds: [...ids, c.id] })} title={restHints.find((h) => h.id === c.id)?.reasons[0]}>
                <Plus size={13} /> {c.title}
                {restHints.some((h) => h.id === c.id) && <span className="rd-near">공고와 가까워요</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {career && <RoleInputs ids={ids} />}
      <LeadNumbersToggle on={layout.leadNumbers} onChange={(leadNumbers) => setLayout({ leadNumbers })} />
      <p className="small muted">
        경험 내용은 <a href="#/me/cards">경험 카드</a>에서 고칠 수 있어요. 여기서 바꾼 순서는 {goal.company}용에만 들어가요.
      </p>
    </section>
  );
}

/** 남긴 버전 다시 열기. 낸 때 내용 그대로 보여 준다 (경험 카드를 나중에 고쳐도 바뀌지 않는다) */
function VersionView({ version, photo }: { version: ResumeVersion; photo?: string }) {
  const j = useJourney();
  const doc: ResumeDoc = { ...version.doc!, photo };
  const tpl = RESUME_TEMPLATES.find((t) => t.id === version.template) ?? RESUME_TEMPLATES[0];
  const [saving, setSaving] = useState(false);
  const goalExists = j.goals.some((g) => g.id === version.goalId);
  const fileName = `${j.profile.name || '이력서'}_${version.template === 'career' ? '경력기술서' : '이력서'}_${version.company}`.replace(/[\\/:*?"<>|\s]+/g, '_');
  const reopen = () => {
    const at = new Date().toISOString();
    j.setProfile((prev) => ({ ...prev, resumeVersions: upsertDraft(prev.resumeVersions, { id: version.goalId, company: version.company, role: version.role }, version, at), updatedAt: at }));
    toast('이 버전 순서로 다시 고칠 수 있어요', `${version.company}용 고치는 중을 이 버전으로 바꿨어요`);
    go(`me/resume/${version.goalId}`);
  };
  const savePdf = async () => {
    const el = document.getElementById('rd-sheet');
    if (!el) return;
    setSaving(true);
    try {
      const r = await saveResumePdf(el, fileName, `${version.company} ${tpl.name}`);
      if (r === 'printed') toast('인쇄 창을 열었어요', '대상에서 "PDF로 저장"을 고르면 돼요');
      else if (r === 'failed') toast('PDF를 만들지 못했어요', '잠시 후 다시 해 주세요');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="page resume-design">
      <a href={goalExists ? `#/me/resume/${version.goalId}` : '#/me/resume'} className="back small">
        <ArrowLeft size={16} /> 이력서 디자인
      </a>
      <h1>{versionTitle(version)}</h1>
      <p className="muted">
        {version.submittedAt ? `${monthDay(version.submittedAt)}에 지원했어요. ` : `${monthDay(version.savedAt)}에 ${version.how === 'word' ? 'Word로' : 'PDF로'} 받았어요. `}
        {tpl.name} 템플릿이에요. 경험 카드를 나중에 고쳐도 이 버전은 그때 내용 그대로예요.
      </p>
      <div className="rd-actions rd-version-actions">
        <button className="btn btn--primary" onClick={reopen}>
          이 순서로 다시 고치기
        </button>
        <CopyToGoal version={version} />
      </div>
      <div className="rd-preview rd-version-preview">
        <div className="rd-paper">
          <ScaledSheet doc={doc} template={version.template} accent={version.accent} sheetId="rd-sheet" leadNumbers={version.leadNumbers} />
        </div>
        <div className="rd-actions">
          <button className="btn" disabled={saving} onClick={() => void savePdf()}>
            <Download size={16} /> PDF 다시 받기
          </button>
          <button className="btn btn--ghost" onClick={() => void saveResumeDocx(doc, version.template, fileName, version.leadNumbers)}>
            <FileText size={16} /> Word 다시 받기
          </button>
        </div>
      </div>
    </div>
  );
}
