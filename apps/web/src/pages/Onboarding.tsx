import { useState } from 'react';
import { applyOnboardingAnswer, ONBOARDING_STEPS, profileCompleteness, STAR_PROMPTS, type Experience, type Profile } from '@cc/core';
import { uid, useProfile } from '../lib/store.ts';
import { extractText } from '../lib/pdf.ts';

type Tab = 'quick' | 'experience' | 'docs';

export function OnboardingPage() {
  const [profile, setProfile] = useProfile();
  const [tab, setTab] = useState<Tab>(profile.careerStage ? 'experience' : 'quick');
  const comp = profileCompleteness(profile);

  return (
    <div className="page">
      <h1>내 정보 정리</h1>
      <p className="lead">
        면접 질문과 서류-답변 일관성 검사의 재료가 됩니다. 모든 내용은 <strong>이 기기에만</strong> 저장돼요.
      </p>
      <div className="meter">
        <div className="meter-fill" style={{ width: `${comp.percent}%` }} />
      </div>
      <div className="tabs">
        <button className={tab === 'quick' ? 'active' : ''} onClick={() => setTab('quick')}>
          1. 객관식 온보딩
        </button>
        <button className={tab === 'experience' ? 'active' : ''} onClick={() => setTab('experience')}>
          2. 대표 경험 ({profile.experiences.length})
        </button>
        <button className={tab === 'docs' ? 'active' : ''} onClick={() => setTab('docs')}>
          3. 이력서·포트폴리오
        </button>
      </div>
      {tab === 'quick' && <QuickSteps profile={profile} setProfile={setProfile} onDone={() => setTab('experience')} />}
      {tab === 'experience' && <Experiences profile={profile} setProfile={setProfile} />}
      {tab === 'docs' && <Docs profile={profile} setProfile={setProfile} />}
    </div>
  );
}

function currentValue(profile: Profile, field: string): string | string[] {
  return (profile as unknown as Record<string, string | string[]>)[field] ?? '';
}

function QuickSteps({ profile, setProfile, onDone }: { profile: Profile; setProfile: (p: Profile) => void; onDone: () => void }) {
  const [i, setI] = useState(0);
  const step = ONBOARDING_STEPS[i];
  const value = currentValue(profile, step.field);
  const [draft, setDraft] = useState('');

  const set = (v: string | string[]) => setProfile(applyOnboardingAnswer(profile, step, v));
  const next = () => {
    setDraft('');
    if (i < ONBOARDING_STEPS.length - 1) setI(i + 1);
    else onDone();
  };
  const list = Array.isArray(value) ? value : [];
  const toggle = (opt: string) => {
    if (list.includes(opt)) set(list.filter((x) => x !== opt));
    else if (!step.max || list.length < step.max) set([...list, opt]);
  };
  const addTag = () => {
    const parts = draft.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length) set(Array.from(new Set([...list, ...parts])));
    setDraft('');
  };

  return (
    <div className="card onboard">
      <div className="muted small">
        {i + 1} / {ONBOARDING_STEPS.length}
      </div>
      <h2>{step.title}</h2>
      {step.help && <p className="muted">{step.help}</p>}

      {step.kind === 'single' && (
        <div className="choices">
          {step.options!.map((o) => (
            <button
              key={o.value}
              className={`choice ${value === o.value ? 'selected' : ''}`}
              onClick={() => {
                set(o.value);
                setTimeout(next, 150);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {(step.kind === 'multi' || step.kind === 'tags') && (
        <>
          <div className="chips">
            {[...(step.options ?? []).map((o) => o.value), ...list.filter((v) => !(step.options ?? []).some((o) => o.value === v))].map((opt) => (
              <button key={opt} className={`chip ${list.includes(opt) ? 'selected' : ''}`} onClick={() => toggle(opt)}>
                {opt}
              </button>
            ))}
          </div>
          {step.kind === 'tags' && (
            <div className="row">
              <input
                value={draft}
                placeholder="직접 입력 후 Enter"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
              <button className="btn" onClick={addTag}>
                추가
              </button>
            </div>
          )}
          {step.max && <p className="muted small">{list.length} / {step.max}개 선택</p>}
        </>
      )}
      {step.kind === 'text' &&
        (step.field === 'motivation' ? (
          <textarea rows={3} value={String(value)} placeholder={step.placeholder} onChange={(e) => set(e.target.value)} />
        ) : (
          <input value={String(value)} placeholder={step.placeholder} onChange={(e) => set(e.target.value)} />
        ))}

      <div className="row spread">
        <button className="btn btn--ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
          이전
        </button>
        <button className="btn btn--primary" onClick={next}>
          {i === ONBOARDING_STEPS.length - 1 ? '경험 정리로' : value && (!Array.isArray(value) || value.length) ? '다음' : '건너뛰기'}
        </button>
      </div>
    </div>
  );
}

const emptyExp = (): Experience => ({ id: uid(), title: '', org: '', period: '', situation: '', action: '', result: '', skills: [] });

function Experiences({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  const [editing, setEditing] = useState<Experience | null>(profile.experiences.length ? null : emptyExp());

  const save = () => {
    if (!editing || !editing.title.trim()) return;
    const others = profile.experiences.filter((e) => e.id !== editing.id);
    setProfile({ ...profile, experiences: [...others, editing], updatedAt: new Date().toISOString() });
    setEditing(null);
  };

  return (
    <div className="stack">
      <p className="muted">면접에서 반복해서 꺼낼 대표 경험 2~4개를 상황·행동·결과(STAR)로 정리해 두세요. 면접관이 이 경험을 짚어 질문합니다.</p>
      {profile.experiences.map((e) => (
        <div key={e.id} className="card exp">
          <div className="row spread">
            <div>
              <strong>{e.title}</strong> <span className="muted small">{[e.org, e.period].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="row">
              <button className="btn btn--sm" onClick={() => setEditing(e)}>
                수정
              </button>
              <button className="btn btn--sm btn--ghost" onClick={() => setProfile({ ...profile, experiences: profile.experiences.filter((x) => x.id !== e.id) })}>
                삭제
              </button>
            </div>
          </div>
          <p className="small">
            <b>S</b> {e.situation || '—'} <b>A</b> {e.action || '—'} <b>R</b> {e.result || '—'}
          </p>
        </div>
      ))}
      {editing ? (
        <div className="card form">
          <div className="grid3">
            <label>
              경험 이름
              <input value={editing.title} placeholder="예: 결제 API 응답속도 개선" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </label>
            <label>
              소속/프로젝트
              <input value={editing.org} placeholder="예: OO회사, 동아리" onChange={(e) => setEditing({ ...editing, org: e.target.value })} />
            </label>
            <label>
              기간
              <input value={editing.period} placeholder="예: 2025.03~2025.08" onChange={(e) => setEditing({ ...editing, period: e.target.value })} />
            </label>
          </div>
          {(['situation', 'action', 'result'] as const).map((k) => (
            <label key={k}>
              {STAR_PROMPTS[k]}
              <textarea rows={2} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
            </label>
          ))}
          <div className="row">
            <button className="btn btn--primary" onClick={save} disabled={!editing.title.trim()}>
              저장
            </button>
            <button className="btn btn--ghost" onClick={() => setEditing(null)}>
              취소
            </button>
          </div>
        </div>
      ) : (
        <button className="btn" onClick={() => setEditing(emptyExp())}>
          + 경험 추가
        </button>
      )}
    </div>
  );
}

function Docs({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const load = async (field: 'resumeText' | 'portfolioText', file?: File) => {
    if (!file) return;
    setBusy(field);
    setErr('');
    try {
      const text = await extractText(file);
      if (!text) throw new Error('텍스트를 찾지 못했습니다. 스캔 이미지 PDF라면 내용을 직접 붙여넣어 주세요.');
      setProfile({ ...profile, [field]: text, updatedAt: new Date().toISOString() });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="stack">
      <p className="muted">PDF·TXT·MD 파일을 고르거나 내용을 붙여넣으세요. 파일은 이 기기에서만 읽고 업로드하지 않습니다. 자기소개서도 여기에 함께 넣으면 답변과 비교해 줍니다.</p>
      {err && <div className="alert">{err}</div>}
      {(
        [
          ['resumeText', '이력서 · 자기소개서'],
          ['portfolioText', '포트폴리오'],
        ] as const
      ).map(([field, label]) => (
        <div key={field} className="card form">
          <div className="row spread">
            <strong>{label}</strong>
            <label className="btn btn--sm">
              {busy === field ? '읽는 중…' : '파일 선택'}
              <input type="file" accept=".pdf,.txt,.md" hidden onChange={(e) => load(field, e.target.files?.[0])} />
            </label>
          </div>
          <textarea rows={8} value={profile[field]} placeholder="내용을 붙여넣어도 됩니다" onChange={(e) => setProfile({ ...profile, [field]: e.target.value })} />
          <span className="muted small">{profile[field].length.toLocaleString()}자</span>
        </div>
      ))}
    </div>
  );
}
