import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileSearch, Mic, Sprout } from 'lucide-react';
import { localDay, START_STEPS, type Goal, type ProviderId } from '@cc/core';
import { uid, useAvatar, useGoals, useProfile, useSettings } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { avatarSrc, Character, DEFAULT_AVATAR, LOOKS } from '../components/Character.tsx';
import { hasAnswer, StepInput } from './Onboarding.tsx';
import { confetti } from '../lib/celebrate.ts';
import { DemoNote } from '../components/DemoNote.tsx';
import { SampleInterview } from '../components/SampleInterview.tsx';
import { clearPendingRoute, pendingRoute } from '../lib/startFlow.ts';
import { useProviders } from '../components/ProviderPicker.tsx';
import '../start.css';

/** 첫 화면에서 약속하는 것 세 가지. 앱이 실제로 해 주는 일만 적는다 */
const PROMISES = [
  { icon: FileSearch, title: '가고 싶은 공고를 나와 비교해요', detail: '공고에 적힌 요건과 내 경험을 맞춰 보고, 채울 일을 알려 드려요.' },
  { icon: Mic, title: '소리 내서 모의면접을 해요', detail: '꼬리질문을 받고, 말버릇과 약한 답을 바로 짚어 드려요.' },
  { icon: Sprout, title: '해낸 만큼 햄스터가 자라요', detail: '연습하고 채운 만큼 눈에 보이게 커져요.' },
];

/**
 * 처음 쓰는 사람의 시작 흐름 (전체 화면). 한 화면에 하나씩 묻고, 위에 진행 표시와 뒤로 가기가 있다.
 * 이 앱으로 얻는 것 → 햄스터 고르기 → 질문 4개 (이름, 경력 단계, 지금 상황, 관심 분야) → AI 고르기 → 준비 완료 → 맞춤 공고.
 * 면접이 잡혔다고 하면 준비 완료 대신 면접 볼 회사와 날짜를 바로 받아 목표를 만든다.
 * 도중에 앱을 닫았다 열면 아직 답하지 않은 질문부터 이어서 한다.
 * 나머지 질문(장점, 도구 등)은 나 › 내 정보와 서류에서 채운다.
 */
export function StartPage() {
  const [profile, setProfile] = useProfile();
  const [avatar, setAvatar] = useAvatar();
  const [settings, setSettings] = useSettings();
  const look = (avatar ?? DEFAULT_AVATAR).look;
  const [, setGoals] = useGoals();
  const total = START_STEPS.length;
  const interview = profile.situation === 'interview';
  // -2: 소개, -1: 햄스터 고르기, 0..N-1: 질문, N: AI 고르기, N+1: 면접 볼 회사와 날짜(면접이 잡힌 사람만), N+2: 준비 완료
  const AI = total;
  const TARGET = total + 1;
  const DONE = total + 2;
  const [i, setStep] = useState(() => {
    if (settings.onboarded) return -2;
    const answered = START_STEPS.map((s) => hasAnswer(profile, s));
    if (!answered.some(Boolean)) return -2;
    const firstEmpty = answered.indexOf(false);
    if (firstEmpty !== -1) return firstEmpty;
    if (!settings.providerChosen) return AI;
    return profile.situation === 'interview' ? TARGET : AI;
  });
  // 앞으로 가면 오른쪽에서, 뒤로 가면 왼쪽에서 화면이 들어온다
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const setI = (n: number) => {
    setDir(n < i ? 'back' : 'fwd');
    setStep(n);
  };
  const step = i >= 0 && i < total ? START_STEPS[i] : null;
  // 진행 표시는 질문과 AI 고르기까지
  const steps = total + 1;
  const asking = i >= 0 && i <= AI;

  // 링크로 처음 들어왔으면 시작 흐름을 마친 뒤 그 화면으로 먼저 보낸다
  const [after] = useState(pendingRoute);
  // 하고 싶은 일도 지금 상황도 안 알려 줬으면 다 건너뛴 것. 이때는 축하하지 않는다
  const skippedAll = !profile.desiredRoles.length && !profile.situation;
  const done = () => {
    setSettings((s) => ({ ...s, onboarded: true }));
    clearPendingRoute();
  };
  const finish = () => {
    done();
    setI(DONE);
    if (!skippedAll) confetti(50);
  };
  const next = () => (i < AI ? setI(i + 1) : interview ? setI(TARGET) : finish());
  const pickProvider = (provider: ProviderId) => setSettings((s) => ({ ...s, provider, providerChosen: true }));

  // 이름은 바로 쓸 수 있게 입력칸에 커서를 둔다
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step?.kind === 'text') bodyRef.current?.querySelector('input')?.focus();
  }, [i]);
  // 면접 볼 회사를 받으면 목표를 만들고 그 목표 화면으로 바로 간다
  const startGoal = (company: string, role: string, interviewDate: string) => {
    const goal: Goal = { id: uid(), company, role, postingText: '', extraNotes: '', interviewDate, createdAt: new Date().toISOString() };
    setGoals((list) => [goal, ...list]);
    done();
    go(`goal/${goal.id}`);
  };
  const name = profile.name.trim();

  return (
    <div className="start">
      {asking && (
        <header className="start-top">
          <button className="icon-only" onClick={() => setI(i - 1)} aria-label="이전">
            <ArrowLeft size={24} />
          </button>
          <div className="start-progress" role="progressbar" aria-valuemin={0} aria-valuemax={steps} aria-valuenow={i + 1}>
            <div style={{ width: `${((i + 1) / steps) * 100}%` }} />
          </div>
          <button className="link-btn" onClick={finish}>
            나중에 할게요
          </button>
        </header>
      )}

      {i === -2 && (
        <div key={i} className={`start-body center start-step ${dir}`}>
          <Character avatar={{ look }} stage={0} size={200} />
          <div className="start-say big">
            <p>안녕하세요! 취업 준비를 같이 할 햄스터예요.</p>
            <p className="muted">혼자 준비하다 막히는 곳을 같이 채워 드릴게요.</p>
          </div>
          <ul className="start-promise">
            {PROMISES.map((p) => (
              <li key={p.title}>
                <span className="promise-icon" aria-hidden>
                  <p.icon size={22} />
                </span>
                <div>
                  <strong>{p.title}</strong>
                  <span>{p.detail}</span>
                </div>
              </li>
            ))}
          </ul>
          <div className="start-actions">
            <button className="btn btn--primary btn--lg btn--block" onClick={() => setI(-1)}>
              시작하기
            </button>
          </div>
        </div>
      )}

      {i === -1 && (
        <div key={i} className={`start-body center start-step ${dir}`}>
          <div className="start-say big">
            <p>함께할 햄스터를 골라 주세요</p>
            <p className="muted">몇 가지만 알려 주면 면접 질문과 채용공고를 나에게 맞춰 드려요.</p>
          </div>
          <Character avatar={{ look }} stage={0} size={220} />
          <div className="look-row">
            {LOOKS.map((l) => (
              <button key={l.id} className={`look-pick ${look === l.id ? 'on' : ''}`} onClick={() => setAvatar({ ...(avatar ?? DEFAULT_AVATAR), look: l.id })} aria-label={l.label} aria-pressed={look === l.id}>
                <img src={avatarSrc(l.id, 0)} alt="" decoding="async" />
                <span>{l.label}</span>
              </button>
            ))}
          </div>
          <div className="start-actions">
            <button className="btn btn--primary btn--lg btn--block" onClick={() => setI(0)}>
              이 햄스터로 할게요
            </button>
          </div>
        </div>
      )}

      {step && (
        <div key={i} ref={bodyRef} className={`start-body start-step ${dir}`}>
          <div className="start-ask">
            <img className="start-ham" src={avatarSrc(look, 0)} alt="" />
            <div className="start-say">
              <p>{step.id === 'stage' && name ? `${name}님은 지금 어떤 단계인가요?` : step.title}</p>
              {step.help && <p className="muted small">{step.help}</p>}
            </div>
          </div>
          <div
            className="start-input"
            onKeyDown={(e) => {
              if (step.kind === 'text' && e.key === 'Enter' && !e.nativeEvent.isComposing) next();
            }}
          >
            <StepInput key={step.id} step={step} profile={profile} setProfile={setProfile} onPicked={next} />
          </div>
          <div className="start-actions">
            <button className="btn btn--primary btn--lg btn--block" onClick={next}>
              {hasAnswer(profile, step) ? '다음' : '건너뛰기'}
            </button>
          </div>
        </div>
      )}

      {i === AI && (
        <div key={i} className={`start-body start-step ${dir}`}>
          <AiPick look={look} value={settings.providerChosen ? settings.provider : null} onPick={pickProvider} onNext={next} />
        </div>
      )}

      {i === TARGET && (
        <div key={i} className={`start-body start-step ${dir}`}>
          <InterviewTarget look={look} name={name} defaultRole={profile.desiredRoles[0] ?? ''} onStart={startGoal} onLater={finish} />
        </div>
      )}

      {i === DONE && (
        <div key={i} className={`start-body center start-step ${dir}`}>
          {skippedAll ? (
            <div className="start-say big">
              <p>{name ? `${name}님, ` : ''}괜찮아요. 나중에 알려 줘도 돼요.</p>
              <p className="muted">하고 싶은 일만 골라 주면 맞는 공고를 찾아 드려요. 오늘 할 일은 햄스터가 하나씩 알려 드려요.</p>
            </div>
          ) : (
            <div className="start-say big">
              <p>{name ? `${name}님, 준비됐어요!` : '준비됐어요!'}</p>
              <p className="muted">
                {profile.desiredRoles.length
                  ? `${profile.desiredRoles.join(', ')} 공고 골라 뒀어요. 마음에 드는 공고를 고르면 내 경험과 비교해서 채울 곳을 알려 드릴게요.`
                  : '오늘 할 일은 햄스터가 하나씩 알려 드려요.'}
              </p>
            </div>
          )}
          <Character avatar={{ look }} stage={0} size={220} happy={!skippedAll} />
          <DemoNote what="모의면접과 공고 비교를 바로 쓸 수 있어요" />
          <div className="start-actions">
            {after ? (
              <button className="btn btn--primary btn--lg btn--block" onClick={() => go(after)}>
                보려던 화면 열기
              </button>
            ) : profile.desiredRoles.length ? (
              <button className="btn btn--primary btn--lg btn--block" onClick={() => go('jobs')}>
                맞춤 공고 보기
              </button>
            ) : null}
            <button className={after || profile.desiredRoles.length ? 'btn btn--ghost btn--block' : 'btn btn--primary btn--lg btn--block'} onClick={() => go('today')}>
              {after || profile.desiredRoles.length ? '오늘 화면으로' : '시작하기'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 면접이 잡힌 사람에게 회사, 직무, 날짜만 받는다. 공고 원문은 목표 화면에서 붙일 수 있다 */
function InterviewTarget({ look, name, defaultRole, onStart, onLater }: { look: string; name: string; defaultRole: string; onStart: (company: string, role: string, date: string) => void; onLater: () => void }) {
  const [company, setCompany] = useState('');
  const [role, setRole] = useState(defaultRole);
  const [date, setDate] = useState('');
  const ready = company.trim() && role.trim();
  return (
    <>
      <div className="start-ask">
        <img className="start-ham" src={avatarSrc(look, 0)} alt="" />
        <div className="start-say">
          <p>{name ? `${name}님, ` : ''}어느 회사 면접이에요?</p>
          <p className="muted small">날짜를 넣으면 남은 날에 맞춰 준비 순서를 짜 드려요.</p>
        </div>
      </div>
      <div className="start-input">
        <label className="start-field">
          회사
          <input value={company} placeholder="예: 오뚜기" autoFocus onChange={(e) => setCompany(e.target.value)} />
        </label>
        <label className="start-field">
          직무
          <input value={role} placeholder="예: 브랜드 마케팅" onChange={(e) => setRole(e.target.value)} />
        </label>
        <label className="start-field">
          면접 날짜
          <input type="date" value={date} min={localDay()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      <div className="start-actions">
        <button className="btn btn--primary btn--lg btn--block" disabled={!ready} onClick={() => onStart(company.trim(), role.trim(), date)}>
          준비 시작하기
        </button>
        <button className="btn btn--ghost btn--block" onClick={onLater}>
          나중에 할게요
        </button>
      </div>
    </>
  );
}

/**
 * 면접 질문과 답변을 봐 줄 AI 고르기. 지금 쓸 수 있는 것만 보여 주고, AI 없이 둘러보기도 고를 수 있다.
 * ChatGPT 구독 연결은 테스트용이라 출시 빌드에서는 보여 주지 않는다.
 */
function AiPick({ look, value, onPick, onNext }: { look: string; value: ProviderId | null; onPick: (id: ProviderId) => void; onNext: () => void }) {
  const { list, error, reload } = useProviders();
  // 서버가 막 다시 뜨는 중이면 한 번 더 물어본다
  const retried = useRef(false);
  useEffect(() => {
    if (!error || retried.current) return;
    retried.current = true;
    const t = window.setTimeout(reload, 1500);
    return () => window.clearTimeout(t);
  }, [error]);
  const ready = (list ?? []).filter((p) => p.available && (import.meta.env.DEV || p.id !== 'chatgpt-subscription'));
  const options = [
    ...ready.map((p) => ({ id: p.id, label: p.label, detail: p.detail })),
    { id: 'demo' as const, label: 'AI 없이 둘러볼게요', detail: '공고 보기와 말하기 연습은 바로 돼요' },
  ];
  const pick = (id: ProviderId) => {
    onPick(id);
    setTimeout(onNext, 180);
  };
  return (
    <>
      <div className="start-ask">
        <img className="start-ham" src={avatarSrc(look, 0)} alt="" />
        <div className="start-say">
          <p>어떤 AI랑 연습할까요?</p>
          <p className="muted small">쓰고 있는 AI 구독이 있으면 그걸로 더 자세히 봐 드려요. 설정에서 언제든 바꿀 수 있어요.</p>
        </div>
      </div>
      <div className="start-input">
        <div className="choices">
          {options.map((o) => (
            <button key={o.id} className={`choice ai-choice ${value === o.id ? 'selected' : ''}`} onClick={() => pick(o.id)}>
              <span>{o.label}</span>
              <small>{o.detail}</small>
            </button>
          ))}
        </div>
        {!list && !error && <p className="muted small">쓸 수 있는 AI를 찾고 있어요</p>}
        {error && (
          <p className="muted small">
            지금은 AI 연결을 확인하지 못했어요. 먼저 둘러보고 설정에서 골라도 돼요.{' '}
            <button className="link-btn" onClick={reload}>
              다시 확인하기
            </button>
          </p>
        )}
        <p className="muted small">AI로 보내는 내용은 <a href="#/legal/privacy">개인정보처리방침</a>에서 볼 수 있어요.</p>
      </div>
      <div className="start-actions">
        <button className="btn btn--primary btn--lg btn--block" onClick={onNext}>
          {value ? '다음' : '건너뛰기'}
        </button>
      </div>
    </>
  );
}

/** 1분 말하기 습관 재 보기 (전체 화면). 오늘 화면과 연습에서 원할 때 연다 */
export function WarmupPage() {
  const [avatar] = useAvatar();
  const look = (avatar ?? DEFAULT_AVATAR).look;
  const back = () => (history.length > 1 ? history.back() : go('today'));
  return (
    <div className="start">
      <header className="start-top">
        <button className="icon-only" onClick={back} aria-label="뒤로">
          <ArrowLeft size={24} />
        </button>
      </header>
      <SampleInterview look={look} onDone={back} />
    </div>
  );
}
