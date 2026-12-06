import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import {
  answersCard,
  answersTurns,
  applyResumeAnswers,
  emptyResumeAnswers,
  exclusiveOption,
  resumeAnswered,
  resumeStepAsk,
  resumeStepFields,
  resumeStepOptions,
  resumeSteps,
  RESUME_STEP_KIND_LABEL,
  type Experience,
  type ResumeAnswers,
  type ResumeStep,
} from '@cc/core';
import { uid, useAvatar, useProfile, useSettings } from '../lib/store.ts';
import { api } from '../lib/api.ts';
import { go } from '../lib/router.ts';
import { confetti } from '../lib/celebrate.ts';
import { clearPendingRoute, pendingRoute } from '../lib/startFlow.ts';
import { assetImg, avatarSrc, Character, DEFAULT_AVATAR } from '../components/Character.tsx';
import '../start.css';
import '../resumeBuilder.css';
import { kv } from '../lib/kv.ts';

/** 답하던 중에 닫아도 이어서 하게 이 기기에 잠깐 둔다 */
const DRAFT_KEY = 'cc.resumeBuilder.v1';

function readDraft(): { a: ResumeAnswers; i: number } | null {
  try {
    const raw = kv.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { a: Partial<ResumeAnswers>; i: number };
    return { a: { ...emptyResumeAnswers(), ...d.a }, i: d.i ?? 0 };
  } catch {
    return null;
  }
}

function writeDraft(a: ResumeAnswers, i: number) {
  try {
    kv.setItem(DRAFT_KEY, JSON.stringify({ a, i }));
  } catch {
    /* noop */
  }
}

function clearDraft() {
  try {
    kv.removeItem(DRAFT_KEY);
  } catch {
    /* noop */
  }
}

/**
 * 질문에 답하며 이력서 초안 만들기 (전체 화면). 시작 흐름에서 이어지거나 오늘 화면 할 일, 이력서 디자인에서 연다.
 * 하나 고르기, 여러 개 고르기, 짧게 쓰기, 풀어 쓰기를 섞어 한 화면에 하나씩 묻고, 끝나면 이력서 칸에 넣는다.
 */
export function ResumeBuilderPage() {
  const [profile, setProfile] = useProfile();
  const [settings] = useSettings();
  const [avatar] = useAvatar();
  const look = (avatar ?? DEFAULT_AVATAR).look;
  const name = profile.name.trim();
  const [saved] = useState(readDraft);
  const [a, setA] = useState<ResumeAnswers>(() => saved?.a ?? emptyResumeAnswers());
  // 경험 카드가 이미 있으면 경험은 다시 묻지 않는다. 시작할 때 한 번 정한다 (끝에서 카드가 생겨도 단계가 바뀌지 않게)
  const [hasCards] = useState(() => profile.experiences.length > 0);
  const steps = resumeSteps(a, { hasCards });
  const [i, setStep] = useState(() => Math.min(saved?.i ?? 0, steps.length - 1));
  const [dir, setDir] = useState<'fwd' | 'back'>('fwd');
  const [phase, setPhase] = useState<'ask' | 'busy' | 'done'>('ask');
  const [card, setCard] = useState<Experience | null>(null);
  const [after] = useState(pendingRoute);
  const step = steps[Math.min(i, steps.length - 1)];

  useEffect(() => {
    if (phase === 'ask') writeDraft(a, i);
  }, [a, i, phase]);

  const setI = (n: number) => {
    setDir(n < i ? 'back' : 'fwd');
    setStep(n);
  };
  const leave = () => (history.length > 1 ? history.back() : go('today'));

  const finish = async (answers: ResumeAnswers) => {
    setPhase('busy');
    const now = new Date().toISOString();
    let c = answersCard(answers, uid(), now);
    // AI가 있으면 내가 쓴 말로만 카드 제목과 칸을 다듬는다. 어디서와 언제는 쓴 그대로 둔다
    if (c && settings.provider !== 'demo') {
      try {
        const d = await api.storyDraft({ provider: settings.provider, goal: 'hardship', role: profile.desiredRoles[0] ?? '', turns: answersTurns(answers) });
        c = { ...c, title: d.title.trim() || c.title, situation: d.situation.trim() || c.situation, action: d.action.trim() || c.action, result: d.result.trim() || c.result };
      } catch {
        // 다듬지 못해도 쓴 그대로 넣는다
      }
    }
    setProfile((p) => applyResumeAnswers(p, answers, c, now, uid()));
    setCard(c);
    clearDraft();
    setPhase('done');
    confetti(40);
  };
  const next = (answers = a) => {
    const list = resumeSteps(answers, { hasCards });
    const at = list.findIndex((s) => s.id === step.id);
    if (at < list.length - 1) setI(at + 1);
    else void finish(answers);
  };

  if (phase === 'busy')
    return (
      <div className="start">
        <div className="start-body center start-step fwd">
          <Character avatar={{ look }} stage={0} size={200} />
          <div className="start-say big">
            <p>적어 준 답으로 이력서 칸을 채우고 있어요</p>
            <p className="muted">쓴 말만 옮기고, 없는 말은 넣지 않아요.</p>
          </div>
        </div>
      </div>
    );

  if (phase === 'done')
    return (
      <div className="start">
        <Done a={a} card={card} cards={profile.experiences.length} look={look} name={name} roles={profile.desiredRoles} after={after} />
      </div>
    );

  return (
    <div className="start">
      <header className="start-top">
        <button className="icon-only" onClick={() => (i === 0 ? leave() : setI(i - 1))} aria-label="이전">
          <ArrowLeft size={24} />
        </button>
        <div className="start-progress" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={i + 1}>
          <div style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
        </div>
        <button className="link-btn" onClick={leave}>
          나중에 할게요
        </button>
      </header>
      <div key={step.id} className={`start-body start-step ${dir}`}>
        <Ask step={step} a={a} name={name} look={look} />
        <div className="start-input">
          <StepAnswer step={step} a={a} roles={profile.desiredRoles} setA={setA} onPicked={next} />
        </div>
        <div className="start-actions">
          <button className="btn btn--primary btn--lg btn--block" onClick={() => next()}>
            {i === steps.length - 1 ? '초안 만들기' : resumeAnswered(step, a) ? '다음' : '건너뛰기'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Ask({ step, a, name, look }: { step: ResumeStep; a: ResumeAnswers; name: string; look: string }) {
  const ask = resumeStepAsk(step, a, name);
  return (
    <div className="start-ask">
      <img className="start-ham" {...assetImg(avatarSrc(look, 0), 100)} alt="" />
      <div className="start-say">
        <span className="rb-kind">{RESUME_STEP_KIND_LABEL[step.kind]}</span>
        <p>{ask.say}</p>
        {ask.help && <p className="muted small">{ask.help}</p>}
      </div>
    </div>
  );
}

function StepAnswer({ step, a, roles, setA, onPicked }: { step: ResumeStep; a: ResumeAnswers; roles: string[]; setA: (a: ResumeAnswers) => void; onPicked: (a: ResumeAnswers) => void }) {
  const [draft, setDraft] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // 쓰는 질문은 바로 쓸 수 있게 첫 칸에 커서를 둔다
  useEffect(() => {
    if (step.kind === 'fields' || step.kind === 'long') box.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [step.id]);

  if (step.kind === 'single') {
    const key = step.key!;
    return (
      <div className="choices">
        {resumeStepOptions(step, a, { desiredRoles: roles }).map((o) => (
          <button
            key={o}
            className={`choice ${a[key] === o ? 'selected' : ''}`}
            onClick={() => {
              const n = { ...a, [key]: o };
              setA(n);
              setTimeout(() => onPicked(n), 180);
            }}
          >
            {o}
          </button>
        ))}
      </div>
    );
  }

  if (step.kind === 'multi') {
    const key = step.key as 'activities' | 'skills' | 'certs';
    const list = a[key];
    const only = exclusiveOption(step);
    const options = resumeStepOptions(step, a, { desiredRoles: roles });
    const toggle = (o: string) => {
      if (list.includes(o)) return setA({ ...a, [key]: list.filter((x) => x !== o) });
      // "아직 없어요"는 다른 것과 함께 고르지 않는다
      setA({ ...a, [key]: o === only ? [o] : [...list.filter((x) => x !== only), o] });
    };
    const add = () => {
      const parts = draft.split(',').map((x) => x.trim()).filter(Boolean);
      if (parts.length) setA({ ...a, [key]: [...new Set([...list.filter((x) => x !== only), ...parts])] });
      setDraft('');
    };
    return (
      <>
        <div className="chips rb-chips">
          {[...options, ...list.filter((x) => !options.includes(x))].map((o) => (
            <button key={o} className={`chip ${list.includes(o) ? 'selected' : ''}`} onClick={() => toggle(o)} aria-pressed={list.includes(o)}>
              {list.includes(o) && <Check size={14} />} {o}
            </button>
          ))}
        </div>
        {step.custom && (
          <div className="row">
            <input
              value={draft}
              placeholder="찾는 게 없으면 직접 쓰고 Enter"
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
        )}
      </>
    );
  }

  if (step.kind === 'fields')
    return (
      <div ref={box} className="start-input">
        {resumeStepFields(step, a).map((f) => (
          <label key={f.key} className="start-field">
            {f.label}
            <input value={String(a[f.key])} inputMode={f.inputMode} placeholder={f.placeholder} onChange={(e) => setA({ ...a, [f.key]: e.target.value })} />
          </label>
        ))}
      </div>
    );

  const key = step.key as 'situation' | 'action' | 'result' | 'intro';
  const ask = resumeStepAsk(step, a, '');
  return (
    <div ref={box} className="start-input">
      <textarea className="rb-long" rows={5} value={a[key]} placeholder={ask.placeholder} onChange={(e) => setA({ ...a, [key]: e.target.value })} />
      <span className="muted small rb-count">{a[key].trim().length}자</span>
    </div>
  );
}

function Done({ a, card, cards, look, name, roles, after }: { a: ResumeAnswers; card: Experience | null; cards: number; look: string; name: string; roles: string[]; after: string | null }) {
  const lines: { label: string; value: string }[] = [];
  if (a.school.trim()) lines.push({ label: '학력', value: [a.school, a.major, a.status].filter((x) => x.trim()).join(' ') });
  if (card) lines.push({ label: '경험', value: card.title });
  else if (cards) lines.push({ label: '경험', value: `경험 카드 ${cards}개` });
  if (a.skills.length) lines.push({ label: '기술', value: a.skills.join(', ') });
  if (a.certs.length) lines.push({ label: '자격증', value: a.certs.join(', ') });
  if (a.intro.trim()) lines.push({ label: '자기소개', value: a.intro.trim() });
  const open = (to: string) => {
    clearPendingRoute();
    go(to);
  };
  return (
    <div className="start-body center start-step fwd">
      <Character avatar={{ look }} stage={0} size={200} happy={lines.length > 0} />
      <div className="start-say big">
        <p>{lines.length ? `${name ? `${name}님, ` : ''}이력서 초안이 생겼어요!` : '괜찮아요. 생각날 때 다시 채워도 돼요.'}</p>
        <p className="muted">{lines.length ? '템플릿을 고르면 바로 PDF나 Word로 받을 수 있어요.' : '대화로 경험을 찾으면 이력서에 넣을 이야기가 모여요.'}</p>
      </div>
      {lines.length > 0 && (
        <ul className="rb-summary">
          {lines.map((l) => (
            <li key={l.label}>
              <span>{l.label}</span>
              <strong>{l.value}</strong>
            </li>
          ))}
        </ul>
      )}
      <div className="start-actions">
        {after ? (
          <button className="btn btn--primary btn--lg btn--block" onClick={() => open(after)}>
            보려던 화면 열기
          </button>
        ) : (
          <button className="btn btn--primary btn--lg btn--block" onClick={() => open('me/resume')}>
            이력서로 보기
          </button>
        )}
        {roles.length > 0 && !after && (
          <button className="btn btn--ghost btn--block" onClick={() => open('jobs')}>
            맞춤 공고 보기
          </button>
        )}
        <button className="btn btn--ghost btn--block" onClick={() => open(card || cards ? 'today' : 'me/discover')}>
          {card || cards ? '오늘 화면으로' : '대화로 경험 찾기'}
        </button>
      </div>
    </div>
  );
}
