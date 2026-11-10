import { ArrowDown, ArrowLeft, ArrowUp, Camera, Check, Download, FileText, Plus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildResume,
  defaultResumeInfo,
  inResume,
  RESUME_ACCENTS,
  RESUME_SECTION_LABEL,
  RESUME_TEMPLATES,
  resumeSectionOrder,
  toggleResume,
  type ResumeDoc,
  type ResumeInfo,
  type ResumeTemplateId,
} from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { uid } from '../lib/store.ts';
import { toast } from '../lib/celebrate.ts';
import { ResumeSheet } from '../components/resume/ResumeSheet.tsx';
import { saveResumeDocx, saveResumePdf } from '../lib/resumeExport.ts';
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
function ScaledSheet({ doc, template, accent, clip, sheetId }: { doc: ResumeDoc; template: ResumeTemplateId; accent: string; clip?: boolean; sheetId?: string }) {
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
        <ResumeSheet doc={doc} template={template} accent={accent} id={sheetId} />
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
 * 이력서 디자인 (#/me/resume). 템플릿 8개 중 하나를 고르고, 내 정보와 경험 카드로 채운 이력서를 PDF나 Word로 받는다.
 * 내용은 내가 적은 것만 들어가고, AI가 새로 쓰지 않는다.
 */
export function ResumeDesignPage() {
  const j = useJourney();
  const p = j.profile;
  const info: ResumeInfo = useMemo(() => {
    const base = p.resumeInfo ?? defaultResumeInfo(p);
    return { ...base, sections: resumeSectionOrder(base) };
  }, [p.resumeInfo, p.desiredRoles, p.motivation]);
  const doc = useMemo(() => buildResume(p, info), [p, info]);
  const set = (patch: Partial<ResumeInfo>) => j.setProfile((prev) => ({ ...prev, resumeInfo: { ...(prev.resumeInfo ?? info), ...patch }, updatedAt: new Date().toISOString() }));
  const tpl = RESUME_TEMPLATES.find((t) => t.id === info.template) ?? RESUME_TEMPLATES[0];
  const photoRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const fileName = `${p.name || '이력서'}_이력서_${tpl.name}`.replace(/[\\/:*?"<>|\s]+/g, '_');

  // 템플릿을 바꾸면 미리보기로 눈을 옮긴다 (좁은 화면에서는 아래에 있어서)
  const preview = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (window.innerWidth < 900) preview.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [info.template]);

  const savePdf = async () => {
    const el = document.getElementById('rd-sheet');
    if (!el) return;
    setSaving(true);
    try {
      const r = await saveResumePdf(el, fileName, `${p.name} 이력서`);
      if (r === 'printed') toast('인쇄 창을 열었어요', '대상에서 "PDF로 저장"을 고르면 돼요');
      else if (r === 'failed') toast('PDF를 만들지 못했어요', '잠시 후 다시 해 주세요');
    } finally {
      setSaving(false);
    }
  };
  const saveWord = async () => {
    const r = await saveResumeDocx(doc, info.template, fileName);
    if (r !== 'cancelled') toast('Word 파일로 저장했어요', info.template === 'standard' || info.template === 'simple' ? '열어서 바로 고칠 수 있어요' : '꾸민 모양은 PDF로 받을 수 있어요');
  };
  const move = (i: number, d: -1 | 1) => {
    const s = [...info.sections];
    const k = i + d;
    if (k < 0 || k >= s.length) return;
    [s[i], s[k]] = [s[k], s[i]];
    set({ sections: s });
  };
  const empty = !doc.sections.length;

  return (
    <div className="page resume-design">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>이력서 디자인</h1>
      <p className="muted">자유 양식으로 낼 때 쓰는 이력서예요. 템플릿을 고르면 내 정보와 경험 카드로 채워져요. 내가 적지 않은 내용은 넣지 않아요.</p>

      <div className="rd-templates" role="radiogroup" aria-label="템플릿">
        {RESUME_TEMPLATES.map((t) => (
          <button key={t.id} role="radio" aria-label={`${t.name}, ${t.desc}`} aria-checked={info.template === t.id} className={`rd-tpl ${info.template === t.id ? 'on' : ''}`} onClick={() => set({ template: t.id })}>
            <ScaledSheet doc={doc} template={t.id} accent={info.accent} clip />
            <span className="rd-tpl-name">
              {info.template === t.id && <Check size={14} />} {t.name}
            </span>
            <span className="rd-tpl-desc">{t.desc}</span>
          </button>
        ))}
      </div>

      <div className="rd-layout">
        <div className="rd-edit">
          {tpl.color && (
            <section className="card rd-card">
              <h2>색</h2>
              <div className="rd-swatches" role="radiogroup" aria-label="색">
                {RESUME_ACCENTS.map((c) => (
                  <button key={c} role="radio" aria-checked={info.accent === c} aria-label={`색 ${c}`} className={`rd-swatch ${info.accent === c ? 'on' : ''}`} style={{ background: c }} onClick={() => set({ accent: c })} />
                ))}
              </div>
            </section>
          )}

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
            <h2>자기소개</h2>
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

          <section className="card rd-card">
            <h2>넣을 경험</h2>
            {j.cards.length ? (
              <>
                <p className="small muted">하나도 고르지 않으면 경험 카드가 전부 들어가요.</p>
                <div className="chips">
                  {j.cards.map((c) => (
                    <button key={c.id} className={`chip ${inResume(p, 'experience', c.id) ? 'selected' : ''}`} onClick={() => j.setProfile(toggleResume(p, 'experience', c.id))}>
                      {c.title}
                    </button>
                  ))}
                </div>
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
            <p className="small muted">
              경험 내용은 <a href="#/me/cards">경험 카드</a>에서, 기술과 강점은 <a href="#/me/profile">내 정보와 서류</a>에서 고칠 수 있어요.
            </p>
          </section>

          <section className="card rd-card">
            <h2>순서와 칸</h2>
            <ul className="rd-sections">
              {info.sections.map((s, i) => (
                <li key={s.key} className={s.on ? '' : 'off'}>
                  <label className="toggle">
                    <input type="checkbox" checked={s.on} onChange={() => set({ sections: info.sections.map((x, k) => (k === i ? { ...x, on: !x.on } : x)) })} />
                    {RESUME_SECTION_LABEL[s.key]}
                  </label>
                  {info.template === 'free' && (
                    <button className={`rd-wide ${s.wide ? 'on' : ''}`} aria-pressed={s.wide} onClick={() => set({ sections: info.sections.map((x, k) => (k === i ? { ...x, wide: !x.wide } : x)) })}>
                      {s.wide ? '넓게' : '반 칸'}
                    </button>
                  )}
                  <span className="row">
                    <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${RESUME_SECTION_LABEL[s.key]} 위로`} disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp size={15} />
                    </button>
                    <button className="icon-btn btn btn--ghost btn--sm" aria-label={`${RESUME_SECTION_LABEL[s.key]} 아래로`} disabled={i === info.sections.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown size={15} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            {info.template === 'free' ? <p className="small muted">자유 구성은 칸마다 넓게(한 줄)나 반 칸(두 줄로 나란히)을 고를 수 있어요.</p> : <p className="small muted">켜 둔 섹션도 내용이 없으면 이력서에 나오지 않아요.</p>}
          </section>
        </div>

        <div className="rd-preview" ref={preview}>
          <div className="rd-preview-head">
            <strong>{tpl.name}</strong>
            <span className="muted small">{tpl.desc}</span>
          </div>
          {empty && <p className="small muted">아직 들어갈 내용이 없어요. 자기소개나 경험 카드를 채워 주세요.</p>}
          <div className="rd-paper">
            <ScaledSheet doc={doc} template={info.template} accent={info.accent} sheetId="rd-sheet" />
          </div>
          <div className="rd-actions">
            <button className="btn btn--primary" disabled={saving} onClick={() => void savePdf()}>
              <Download size={16} /> PDF로 저장
            </button>
            <button className="btn btn--ghost" onClick={() => void saveWord()}>
              <FileText size={16} /> Word로 받기
            </button>
          </div>
          {info.template !== 'standard' && info.template !== 'simple' && <p className="small muted">Word는 고치기 쉬운 단순한 모양으로 받아져요. 꾸민 모양 그대로는 PDF로 받아 주세요.</p>}
        </div>
      </div>
    </div>
  );
}
