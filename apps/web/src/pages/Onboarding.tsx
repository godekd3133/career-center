import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { applyOnboardingAnswer, ONBOARDING_STEPS, profileCompleteness, type Profile } from '@cc/core';
import { useProfile } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { extractText } from '../lib/pdf.ts';

type Tab = 'quick' | 'docs';

export function OnboardingPage() {
  const [profile, setProfile] = useProfile();
  const [tab, setTab] = useState<Tab>('quick');
  const comp = profileCompleteness(profile);

  return (
    <div className="page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>내 정보와 서류</h1>
      <p className="lead">면접 질문을 나에게 맞추는 데 써요. 모든 내용은 이 기기에만 저장돼요.</p>
      <div className="meter">
        <div className="meter-fill" style={{ width: `${comp.percent}%` }} />
      </div>
      <div className="tabs">
        <button className={tab === 'quick' ? 'active' : ''} onClick={() => setTab('quick')}>
          나에 대해
        </button>
        <button className={tab === 'docs' ? 'active' : ''} onClick={() => setTab('docs')}>
          이력서와 포트폴리오
        </button>
      </div>
      {tab === 'quick' && <QuickSteps profile={profile} setProfile={setProfile} onDone={() => go('me/discover')} />}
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
                placeholder="직접 쓰고 Enter"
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
          {i === ONBOARDING_STEPS.length - 1 ? '대화로 경험 찾기' : value && (!Array.isArray(value) || value.length) ? '다음' : '건너뛰기'}
        </button>
      </div>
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
      if (!text) throw new Error('글자를 읽지 못했어요. 사진으로 된 PDF라면 내용을 복사해 붙여 넣어 주세요.');
      setProfile({ ...profile, [field]: text, updatedAt: new Date().toISOString() });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="stack">
      <p className="muted">PDF나 텍스트 파일을 고르거나 내용을 붙여 넣어 주세요. 파일은 이 기기에서만 읽고 어디에도 올리지 않아요. 자기소개서도 함께 넣으면 면접 답변과 다른 곳을 짚어 드려요.</p>
      {err && <div className="alert">{err}</div>}
      {(
        [
          ['resumeText', '이력서와 자기소개서'],
          ['portfolioText', '포트폴리오'],
        ] as const
      ).map(([field, label]) => (
        <div key={field} className="card form">
          <div className="row spread">
            <strong>{label}</strong>
            <label className="btn btn--sm">
              {busy === field ? '읽고 있어요…' : '파일 고르기'}
              <input type="file" accept=".pdf,.txt,.md" hidden onChange={(e) => load(field, e.target.files?.[0])} />
            </label>
          </div>
          <textarea rows={8} value={profile[field]} placeholder="내용을 붙여 넣어도 돼요" onChange={(e) => setProfile({ ...profile, [field]: e.target.value })} />
          <span className="muted small">{profile[field].length.toLocaleString()}자</span>
        </div>
      ))}
    </div>
  );
}
