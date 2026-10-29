import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { ONBOARDING_STEPS } from '@cc/core';
import { useAvatar, useProfile, useSettings } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { avatarSrc, Character, DEFAULT_AVATAR, LOOKS } from '../components/Character.tsx';
import { hasAnswer, StepInput } from './Onboarding.tsx';
import { confetti } from '../lib/celebrate.ts';

/**
 * 처음 쓰는 사람의 시작 흐름 (전체 화면).
 * 햄스터 고르기 → 질문 몇 개 (햄스터가 묻는다) → 준비 완료.
 * 나중에 고칠 때는 나 › 내 정보와 서류에서 같은 질문을 다시 볼 수 있다.
 */
export function StartPage() {
  const [profile, setProfile] = useProfile();
  const [avatar, setAvatar] = useAvatar();
  const [settings, setSettings] = useSettings();
  const look = (avatar ?? DEFAULT_AVATAR).look;
  // -1: 햄스터 고르기, 0..N-1: 질문, N: 준비 완료
  const [i, setI] = useState(-1);
  const total = ONBOARDING_STEPS.length;
  const step = i >= 0 && i < total ? ONBOARDING_STEPS[i] : null;

  const finish = () => {
    setSettings({ ...settings, onboarded: true });
    setI(total);
    confetti(50);
  };
  const next = () => (i < total - 1 ? setI(i + 1) : finish());
  const name = profile.name.trim();

  return (
    <div className="start">
      {i >= 0 && i < total && (
        <header className="start-top">
          <button className="icon-only" onClick={() => setI(i - 1)} aria-label="이전">
            <ArrowLeft size={24} />
          </button>
          <div className="start-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={i + 1}>
            <div style={{ width: `${((i + 1) / total) * 100}%` }} />
          </div>
          <button className="link-btn" onClick={finish}>
            나중에 할게요
          </button>
        </header>
      )}

      {i === -1 && (
        <div className="start-body center">
          <div className="start-say big">
            <p>안녕하세요! 같이 취업을 준비할 햄스터예요.</p>
            <p className="muted">몇 가지만 알려 주면 면접 질문과 채용공고를 나에게 맞춰 드려요.</p>
          </div>
          <Character avatar={{ look }} stage={0} size={220} />
          <p className="start-label">함께할 햄스터를 골라 주세요</p>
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
              시작하기
            </button>
          </div>
        </div>
      )}

      {step && (
        <div className="start-body">
          <div className="start-ask">
            <img className="start-ham" src={avatarSrc(look, 0)} alt="" />
            <div className="start-say">
              <p>{step.title}</p>
              {step.help && <p className="muted small">{step.help}</p>}
            </div>
          </div>
          <div className="start-input">
            <StepInput key={step.id} step={step} profile={profile} setProfile={setProfile} onPicked={next} />
          </div>
          <div className="start-actions">
            <button className="btn btn--primary btn--lg btn--block" onClick={next}>
              {i === total - 1 ? '다 했어요' : hasAnswer(profile, step) ? '다음' : '건너뛰기'}
            </button>
          </div>
        </div>
      )}

      {i === total && (
        <div className="start-body center">
          <div className="start-say big">
            <p>{name ? `${name}님, 준비됐어요!` : '준비됐어요!'}</p>
            <p className="muted">
              {profile.desiredRoles.length ? `${profile.desiredRoles.join(', ')}에 맞춰 질문과 공고를 골라 드릴게요. ` : ''}이제 면접에서 꺼낼 내 이야기를 같이 찾아봐요.
            </p>
          </div>
          <Character avatar={{ look }} stage={0} size={220} happy />
          <div className="start-actions">
            <button className="btn btn--primary btn--lg btn--block" onClick={() => go('me/discover')}>
              대화로 경험 찾기
            </button>
            <button className="btn btn--ghost btn--block" onClick={() => go('today')}>
              오늘 화면으로
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
