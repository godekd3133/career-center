import { ArrowLeft, MessagesSquare, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { applyOnboardingAnswer, broadRoleFamily, resumeStarted, familiesOf, motivationExample, ONBOARDING_STEPS, profileCompleteness, profileStart, resumeLines, ROLE_FAMILIES, toolSuggestions, type OnboardingStep, type Profile } from '@cc/core';
import { useProfile } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { extractText } from '../lib/pdf.ts';
import { saveFile } from '../lib/download.ts';
import { toast } from '../lib/celebrate.ts';
import '../resumeBuilder.css';
import { safeHref } from '../lib/safeHref.ts';
import { savedNote } from '../lib/sync.ts';

type Tab = 'quick' | 'docs' | 'resume';

export function OnboardingPage({ tab: start }: { tab?: string }) {
  const [profile, setProfile] = useProfile();
  // 주소로 탭을 바로 열 수 있다 (#/me/profile/docs). 탭을 정하지 않고 열면 아직 비어 있는 곳부터 보여 준다
  const [first] = useState(() => profileStart(profile));
  const [tab, setTab] = useState<Tab>(start === 'docs' || start === 'resume' ? start : start === 'quick' ? 'quick' : first.tab);
  const comp = profileCompleteness(profile);

  return (
    <div className="page">
      <a href="#/me" className="back small">
        <ArrowLeft size={16} /> 나
      </a>
      <h1>내 정보와 서류</h1>
      <p className="lead">공고마다 이력서와 자소서를 맞추고, 면접 질문을 나에게 맞추는 데 써요. {savedNote()}</p>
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
        <button className={tab === 'resume' ? 'active' : ''} onClick={() => setTab('resume')}>
          이력서 초안
        </button>
      </div>
      {tab === 'quick' && <QuickSteps start={first.step} profile={profile} setProfile={setProfile} onDone={() => go('me')} />}
      {tab === 'docs' && <Docs profile={profile} setProfile={setProfile} />}
      {tab === 'resume' && <ResumeDraft profile={profile} />}
    </div>
  );
}

function currentValue(profile: Profile, field: string): string | string[] {
  return (profile as unknown as Record<string, string | string[]>)[field] ?? '';
}

/** 온보딩 질문 하나의 입력: 하나 고르기, 여러 개 고르기, 직접 쓰기 */
export function StepInput({ step, profile, setProfile, onPicked }: { step: OnboardingStep; profile: Profile; setProfile: (p: Profile) => void; onPicked?: () => void }) {
  const value = currentValue(profile, step.field);
  const [draft, setDraft] = useState('');
  const set = (v: string | string[]) => setProfile(applyOnboardingAnswer(profile, step, v));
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
  if (step.kind === 'roles') return <RolePicker profile={profile} setProfile={setProfile} onPicked={onPicked} />;
  // 도구와 자격증은 고른 직무의 직군에 맞춰 추천한다
  const options = step.field === 'skills' ? toolSuggestions(profile.desiredRoles).map((v) => ({ value: v, label: v })) : (step.options ?? []);
  const placeholder = step.field === 'motivation' ? `예: ${motivationExample(profile.desiredRoles)}` : step.placeholder;
  return (
    <>
      {step.kind === 'single' && (
        <div className="choices">
          {step.options!.map((o) => (
            <button
              key={o.value}
              className={`choice ${value === o.value ? 'selected' : ''}`}
              onClick={() => {
                set(o.value);
                if (onPicked) setTimeout(onPicked, 180);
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
            {[...options.map((o) => o.value), ...list.filter((v) => !options.some((o) => o.value === v))].map((opt) => (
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
              <button className="btn" onClick={addTag} disabled={!draft.trim()}>
                추가하기
              </button>
            </div>
          )}
          {step.max && <p className="muted small">{list.length} / {step.max}개 골랐어요</p>}
        </>
      )}
      {step.kind === 'text' &&
        (step.field === 'motivation' ? (
          <textarea rows={3} value={String(value)} placeholder={placeholder} onChange={(e) => set(e.target.value)} />
        ) : (
          <input value={String(value)} placeholder={placeholder} onChange={(e) => set(e.target.value)} />
        ))}
    </>
  );
}

/**
 * 하고 싶은 일 고르기: 분야를 먼저 고르면 그 분야의 세부 직무가 열린다.
 * 여러 분야에서 여러 직무를 골라도 되고, 직접 쓸 수도 있다.
 */
function RolePicker({ profile, setProfile, onPicked }: { profile: Profile; setProfile: (p: Profile) => void; onPicked?: () => void }) {
  const roles = profile.desiredRoles;
  const [open, setOpen] = useState<string>(() => familiesOf(roles)[0]?.id ?? '');
  const [draft, setDraft] = useState('');
  const set = (next: string[]) => setProfile({ ...profile, desiredRoles: next, updatedAt: new Date().toISOString() });
  const toggle = (r: string) => set(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r]);
  const fam = ROLE_FAMILIES.find((f) => f.id === open);
  const custom = roles.filter((r) => !ROLE_FAMILIES.some((f) => f.roles.includes(r) || f.legacy?.includes(r)));
  // 예전 넓은 이름(게임 개발)을 골라 둔 사람은 그대로 두고 세부 직무를 고르라고 권한다
  const broad = broadRoleFamily(roles);
  const add = () => {
    const parts = draft.split(',').map((x) => x.trim()).filter(Boolean);
    if (parts.length) set([...new Set([...roles, ...parts])]);
    setDraft('');
  };
  return (
    <div className="role-picker">
      <div className="chips families">
        {ROLE_FAMILIES.map((f) => {
          const n = [...f.roles, ...(f.legacy ?? [])].filter((r) => roles.includes(r)).length;
          return (
            <button key={f.id} className={`chip ${open === f.id ? 'selected' : ''} ${n ? 'has-pick' : ''}`} onClick={() => setOpen(open === f.id ? '' : f.id)} aria-expanded={open === f.id}>
              {f.label}
              {n > 0 && <span className="pick-count">{n}</span>}
            </button>
          );
        })}
      </div>
      {fam && (
        <div className="role-sub">
          <p className="muted small">
            {broad?.family.id === fam.id ? `예전에 고른 ${broad.role}도 그대로 두었어요. 세부 직무를 고르면 더 맞는 공고를 찾아 드려요.` : `${fam.label}에서 하고 싶은 일을 골라 주세요.`}
          </p>
          <div className="chips">
            {[...(fam.legacy ?? []).filter((r) => roles.includes(r)), ...fam.roles].map((r) => (
              <button key={r} className={`chip ${roles.includes(r) ? 'selected' : ''}`} onClick={() => toggle(r)}>
                {r}
              </button>
            ))}
          </div>
        </div>
      )}
      {custom.length > 0 && (
        <div className="chips">
          {custom.map((r) => (
            <button key={r} className="chip selected" onClick={() => toggle(r)}>
              {r}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <input
          value={draft}
          placeholder="찾는 직무가 없으면 직접 써 주세요"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
        />
        <button className="btn" onClick={add} disabled={!draft.trim()}>
          추가하기
        </button>
      </div>
      {onPicked && !roles.length && (
        <button className="link-btn" onClick={onPicked}>
          아직 잘 모르겠어요
        </button>
      )}
    </div>
  );
}

export function hasAnswer(profile: Profile, step: OnboardingStep) {
  const v = currentValue(profile, step.field);
  return Array.isArray(v) ? v.length > 0 : !!String(v).trim();
}

function QuickSteps({ start, profile, setProfile, onDone }: { start: number; profile: Profile; setProfile: (p: Profile) => void; onDone: () => void }) {
  const [i, setI] = useState(start);
  const step = ONBOARDING_STEPS[i];
  const next = () => (i < ONBOARDING_STEPS.length - 1 ? setI(i + 1) : onDone());
  return (
    <div className="card onboard">
      <div className="muted small">
        {i + 1} / {ONBOARDING_STEPS.length}
      </div>
      <h2>{step.title}</h2>
      {step.help && <p className="muted">{step.help}</p>}
      <StepInput key={step.id} step={step} profile={profile} setProfile={setProfile} onPicked={next} />
      <div className="row spread">
        <button className="btn btn--ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
          이전
        </button>
        <button className="btn btn--primary" onClick={next}>
          {i === ONBOARDING_STEPS.length - 1 ? '저장하기' : '다음'}
        </button>
      </div>
    </div>
  );
}

function Docs({ profile, setProfile }: { profile: Profile; setProfile: (p: Profile) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const load = async (field: 'resumeText' | 'portfolioText', file?: File) => {
    if (!file) return;
    setBusy(field);
    setErr('');
    setNote('');
    try {
      const { text, note } = await extractText(file);
      if (!text) {
        setErr('글자를 읽지 못했어요. 사진으로 된 PDF라면 내용을 복사해 붙여 넣어 주세요.');
        return;
      }
      setProfile({ ...profile, [field]: text, updatedAt: new Date().toISOString() });
      if (note) setNote(note);
    } catch (e) {
      console.warn('서류 읽기 실패', e);
      setErr('파일을 읽지 못했어요. PDF나 Word 파일인지 확인하거나, 내용을 복사해 붙여 넣어 주세요.');
    } finally {
      setBusy(null);
    }
  };
  const started = resumeStarted(profile);
  return (
    <div className="stack">
      <a className={`card docs-talk ${started ? '' : 'docs-talk--key'}`} href="#/start/resume">
        <MessagesSquare size={22} aria-hidden />
        <span>
          <strong>{started ? '대화로 이력서 더 채우기' : '이력서 파일이 없어도 돼요'}</strong>
          <span className="small muted">{started ? '햄스터가 학력, 경험, 기술을 다시 물어보고 이력서 칸에 더해 드려요.' : '햄스터가 묻는 말에 고르거나 짧게 답하면 이력서 초안이 만들어져요.'}</span>
        </span>
        <span className="btn btn--primary btn--sm">{started ? '더 채우기' : '대화로 만들기'}</span>
      </a>
      <p className="muted">이미 있는 이력서는 PDF나 텍스트 파일을 고르거나 내용을 붙여 넣어 주세요. 파일은 이 기기에서만 읽고 어디에도 올리지 않아요. 자기소개서도 함께 넣으면 면접 답변과 다른 곳을 짚어 드려요.</p>
      {err && <div className="alert">{err}</div>}
      {note && <p className="note">{note}</p>}
      {(profile.resumeText.trim() || profile.portfolioText.trim()) && (
        <a className="card docs-talk" href="#/me/import">
          <Sparkles size={22} aria-hidden />
          <span>
            <strong>넣은 서류로 경험 채우기</strong>
            <span className="small muted">서류에 적힌 경험을 꺼내 두고, 이미 있는 경험은 빈 칸만 채워요.</span>
          </span>
          <span className="btn btn--sm">꺼내기</span>
        </a>
      )}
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

/** 사용자가 "이력서에 넣기"로 고른 것만 모은 이력서 초안 */
function ResumeDraft({ profile }: { profile: Profile }) {
  const r = resumeLines(profile);
  const empty = !r.certs.length && !r.experiences.length;
  const download = () => {
    const lines = [`# ${profile.name || '이름'} 이력서 초안`, ''];
    if (profile.desiredRoles.length) lines.push(`희망 직무: ${profile.desiredRoles.join(', ')}`, '');
    if (r.experiences.length) {
      lines.push('## 경험');
      for (const e of r.experiences) {
        lines.push(`### ${e.title}${e.meta ? ` (${e.meta})` : ''}`, ...e.bullets.map((b) => `- ${b}`));
        if (e.link) lines.push(`- 결과물: ${e.link}`);
        lines.push('');
      }
    }
    if (r.certs.length) lines.push('## 자격증', ...r.certs.map((c) => `- ${c}`), '');
    if (profile.skills.length) lines.push('## 기술', profile.skills.join(', '));
    void saveFile(new Blob([lines.join('\n')], { type: 'text/markdown' }), '이력서-초안.md');
  };
  const [busy, setBusy] = useState(false);
  const downloadWord = async () => {
    setBusy(true);
    try {
      // Word 파일을 만드는 코드는 커서 누를 때만 불러온다
      const { resumeDocx } = await import('../lib/resume-docx.ts');
      await saveFile(await resumeDocx(profile), `${profile.name || '내'}-이력서-초안.docx`);
    } catch (e) {
      console.warn(e);
      toast('Word 파일을 만들지 못했어요', '글자만 받기로 받아 주세요.');
    } finally {
      setBusy(false);
    }
  };
  if (empty)
    return (
      <div className="empty card">
        <p>아직 이력서에 넣은 게 없어요.</p>
        <p className="muted small">햄스터가 묻는 말에 답하면 학력, 경험, 기술로 초안을 만들어 드려요. 대화로 경험을 찾거나 과제를 끝내도 "이력서에 넣을까요?"를 물어볼게요.</p>
        <div className="row">
          <a className="btn btn--primary" href="#/start/resume">
            대화로 이력서 만들기
          </a>
          <a className="btn btn--ghost" href="#/me/discover">
            대화로 경험 찾기
          </a>
          <a className="btn btn--ghost" href="#/me/cards">
            경험 카드 보러 가기
          </a>
        </div>
      </div>
    );
  return (
    <div className="card resume">
      <h2>{profile.name || '내'} 이력서 초안</h2>
      {profile.desiredRoles.length > 0 && <p className="muted">{profile.desiredRoles.join(', ')}</p>}
      {r.experiences.length > 0 && (
        <>
          <h3>경험</h3>
          {r.experiences.map((e) => (
            <div key={e.title} className="resume-exp">
              <strong>{e.title}</strong> {e.meta && <span className="muted small">{e.meta}</span>}
              <ul>
                {e.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
                {e.link && (
                  <li>
                    {safeHref(e.link) ? (
                      <a href={safeHref(e.link)!} target="_blank" rel="noreferrer">
                        {e.link}
                      </a>
                    ) : (
                      e.link
                    )}
                  </li>
                )}
              </ul>
            </div>
          ))}
        </>
      )}
      {r.certs.length > 0 && (
        <>
          <h3>자격증</h3>
          <ul>
            {r.certs.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
      {profile.skills.length > 0 && (
        <>
          <h3>기술</h3>
          <p>{profile.skills.join(', ')}</p>
        </>
      )}
      <div className="row">
        <button className="btn btn--primary" disabled={busy} onClick={() => void downloadWord()}>
          Word 파일로 받기
        </button>
        <button className="btn btn--ghost" onClick={() => window.print()}>
          PDF로 저장하기
        </button>
        <button className="link-btn small" onClick={download}>
          글자만 받기
        </button>
      </div>
      <p className="muted small">내가 적은 사실만 옮겼어요. 실제로 낼 때는 회사 양식에 맞춰 다듬어 주세요.</p>
    </div>
  );
}
