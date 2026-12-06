import { ArrowLeft, ArrowRight, Check, Copy, Crosshair, FilePlus2, FileText, MessageCircle, Plus, RotateCcw, X, ArrowLeftRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  applyTailorEdits,
  countChars,
  findPastAnswers,
  resumeTailorSource,
  TAILOR_KIND_TEXT,
  type CharUnit,
  type Experience,
  type Goal,
  type TailoredLetter,
  type TailorEdit,
  type TailorTarget,
  withJosa,
} from '@cc/core';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import './formRewrite.css';
import './tailor.css';
import '../../probeMap.css';

const KIND_ORDER: TailorTarget['kind'][] = ['required', 'preferred', 'trait', 'duty'];

type Draft = { question: string; limit: string; unit: CharUnit; original: string; formItemId?: string };
const EMPTY: Draft = { question: '', limit: '', unit: 'withSpaces', original: '' };

/** 경험 카드를 AI에 넘길 한 줄로. 카드에 적힌 것만 넘겨서 지어낸 카드 이야기를 걸러 낼 수 있게 한다 */
const cardLine = (c: Experience) => ({
  title: c.title,
  detail: [c.org && `${c.org}${c.period ? `, ${c.period}` : ''}`, c.situation && `상황 ${c.situation}`, c.action && `한 일 ${c.action}`, c.result && `결과 ${c.result}`, c.skills.length ? `쓴 기술 ${c.skills.join(', ')}` : '']
    .filter(Boolean)
    .join(' / ')
    .slice(0, 2000),
});

/**
 * 공고에 맞춰 고치기 (#/goal/<id>/tailor).
 * 내가 이미 쓴 자소서 글을 이 회사의 인재상, 하는 일, 자격요건, 우대사항에 맞춰 고칠 곳을 골라 준다.
 * 1. 고칠 글 고르기: 이 목표의 양식 답, 다른 회사에 쓴 비슷한 문항의 답, 붙여 넣기
 * 2. 회사가 보는 것: 글에 드러나는지, 안 드러나면 내 경험 카드 중 무엇을 꺼내면 되는지
 * 3. 고칠 곳: 고침마다 넣을지 고른다. 내 문장을 살리고 필요한 만큼만 바꾼다
 * 4. 고친 글: 직접 다듬고 복사하거나 양식 답에 넣는다. 이 목표에 저장돼 다음 지원 때 다시 찾을 수 있다
 */
export function TailorPage({ goal, update, resume = false }: { goal: Goal; update: (patch: Partial<Goal>) => void; resume?: boolean }) {
  if (resume) return <ResumeTailor goal={goal} update={update} />;
  return <LetterTailor goal={goal} update={update} />;
}

function LetterTailor({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const saved = goal.tailored ?? [];
  const [openId, setOpenId] = useState<string | null>(saved[0]?.id ?? null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const letter = saved.find((t) => t.id === openId) ?? null;

  const save = (next: TailoredLetter) => {
    const list = saved.some((t) => t.id === next.id) ? saved.map((t) => (t.id === next.id ? next : t)) : [next, ...saved];
    update({ tailored: list });
  };

  const check = () =>
    run(async (signal) => {
      const limit = Number(draft.limit) || 0;
      const review = await api.tailor(
        {
          provider: settings.provider,
          company: goal.company,
          role: goal.role,
          postingText: goal.postingText,
          traits: goal.research?.talentTraits.map((t) => `${t.trait}: ${t.description}`).join('\n') ?? '',
          question: draft.question.trim(),
          limit,
          unit: draft.unit,
          text: draft.original.trim(),
          cards: j.cards.map(cardLine),
        },
        signal,
      );
      const accepted = review.edits.map((e) => e.id);
      const original = draft.original.trim();
      const next: TailoredLetter = {
        id: uid(),
        question: draft.question.trim(),
        limit,
        unit: draft.unit,
        original,
        text: applyTailorEdits(original, review.edits, accepted).text,
        review,
        accepted,
        formItemId: draft.formItemId,
        updatedAt: new Date().toISOString(),
      };
      save(next);
      setOpenId(next.id);
      setDraft(EMPTY);
    });

  return (
    <div className="page narrow form-rewrite tailor">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>공고에 맞춰 고치기</h1>
      <p className="muted">내가 쓴 자소서에서 {withJosa(goal.company, '이', '가')} 보는 것에 맞춰 고칠 곳만 골라 드려요. 내가 적지 않은 경험이나 숫자는 넣지 않아요.</p>
      <a className="card card--link probe-entry" href={`#/goal/${goal.id}/tailor/resume`}>
        <FileText size={20} aria-hidden />
        <span>
          <strong>{goal.tailoredResume ? `${goal.company}용 이력서 보기` : '이력서도 이 공고에 맞추기'}</strong>
          <span className="small muted"> 표준 이력서 줄 중 이 공고에 맞춰 고칠 곳만 골라 드려요.</span>
        </span>
      </a>
      {!saved.length && !goal.formRewrite?.items.some((it) => it.text.trim()) && (
        <p className="small muted">
          아직 쓴 글이 없다면 <a href={`#/goal/${goal.id}/form`}>자소서 쓰기</a>부터 해 보세요.
        </p>
      )}

      {saved.length > 0 && (
        <div className="tl-saved" role="tablist" aria-label="고친 글">
          {saved.map((t) => (
            <button key={t.id} role="tab" aria-selected={t.id === openId} className={`chip ${t.id === openId ? 'selected' : ''}`} onClick={() => setOpenId(t.id)}>
              {t.question ? t.question.slice(0, 18) : '문항 없는 글'}
            </button>
          ))}
          <button role="tab" aria-selected={openId === null} className={`chip ${openId === null ? 'selected' : ''}`} onClick={() => setOpenId(null)}>
            <Plus size={14} /> 다른 글 고치기
          </button>
        </div>
      )}

      {letter ? (
        <LetterView key={letter.id} goal={goal} letter={letter} onChange={save} update={update} onRemove={() => {
          const before = goal.tailored;
          update({ tailored: saved.filter((t) => t.id !== letter.id) });
          setOpenId(null);
          toast('고친 글을 지웠어요', '', { ms: 6000, action: { label: '되돌리기', run: () => update({ tailored: before }) } });
        }} />
      ) : (
        <PickStep goal={goal} draft={draft} setDraft={setDraft} />
      )}

      {!letter && (
        <>
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="공고와 내 글을 맞춰 보고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <button className="btn btn--primary" disabled={draft.original.trim().length < 20} onClick={check}>
              <ArrowLeftRight size={16} /> 공고와 맞춰 보기
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * 표준 이력서 줄을 이 공고에 맞춰 고치기 (#/goal/<id>/tailor/resume).
 * 자소서 고치기와 같은 흐름(서버 /api/tailor에 doc='resume')으로 회사가 보는 것을 짚고, 이력서 줄마다 고칠 곳을 고른다.
 * 고친 이력서는 이 목표에만 남고(goal.tailoredResume) 표준 이력서는 그대로 둔다. 표준 이력서가 없으면 경험 카드를 줄로 옮겨 쓴다
 */
function ResumeTailor({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const source = resumeTailorSource(j.profile);
  const saved = goal.tailoredResume;
  const changed = !!saved && saved.original !== source;
  const fromCards = !j.profile.resumeText.trim();
  const lineCount = source.split('\n').filter((l) => l.trim()).length;

  const check = () =>
    run(async (signal) => {
      const original = source.slice(0, 8000);
      const review = await api.tailor(
        {
          provider: settings.provider,
          company: goal.company,
          role: goal.role,
          postingText: goal.postingText,
          traits: goal.research?.talentTraits.map((t) => `${t.trait}: ${t.description}`).join('\n') ?? '',
          question: '',
          limit: 0,
          unit: 'withSpaces',
          text: original,
          cards: j.cards.map(cardLine),
          doc: 'resume',
        },
        signal,
      );
      if (signal.aborted) return;
      const accepted = review.edits.map((e) => e.id);
      update({
        tailoredResume: {
          id: saved?.id ?? uid(),
          question: '',
          limit: 0,
          unit: 'withSpaces',
          original,
          text: applyTailorEdits(original, review.edits, accepted, { lines: true }).text,
          review,
          accepted,
          updatedAt: new Date().toISOString(),
        },
      });
    });

  return (
    <div className="page narrow form-rewrite tailor">
      <a href={`#/goal/${goal.id}/tailor`} className="back small">
        <ArrowLeft size={16} /> 공고에 맞춰 고치기
      </a>
      <h1>이력서를 공고에 맞추기</h1>
      <p className="muted">표준 이력서 줄을 {withJosa(goal.company, '이', '가')} 보는 것에 맞춰 고칠 곳만 골라 드려요. 표준 이력서는 그대로 두고, 고친 이력서는 {goal.company}용으로만 남아요.</p>
      {!source ? (
        <p className="small muted">
          아직 이력서가 없어요. <a href="#/me/profile/docs">이력서 넣기</a>나 <a href="#/start/resume">질문에 답하며 채우기</a>부터 해 보세요.
        </p>
      ) : (
        !saved && <p className="small muted">{fromCards ? `붙여 넣은 이력서가 없어서 경험 카드를 이력서 ${lineCount}줄로 옮겨 볼게요.` : `표준 이력서 ${lineCount}줄을 볼게요.`}</p>
      )}
      {changed && <p className="small muted">표준 이력서가 바뀌었어요. 다시 맞춰 보면 바뀐 줄로 다시 골라 드려요.</p>}
      {saved && (
        <LetterView
          key={saved.updatedAt}
          goal={goal}
          letter={saved}
          resume
          onChange={(next) => update({ tailoredResume: next })}
          update={update}
          onRemove={() => {
            update({ tailoredResume: undefined });
            toast('고친 이력서를 지웠어요', '', { ms: 6000, action: { label: '되돌리기', run: () => update({ tailoredResume: saved }) } });
          }}
        />
      )}
      {error && <div className="alert">{error}</div>}
      {source &&
        (busy ? (
          <InlineWaiting text="공고와 내 이력서를 맞춰 보고 있어요. 1분쯤 걸려요." onCancel={() => cancel()} />
        ) : (
          (!saved || changed) && (
            <button className="btn btn--primary" disabled={source.length < 20} onClick={check}>
              <ArrowLeftRight size={16} /> {saved ? '다시 맞춰 보기' : '공고와 맞춰 보기'}
            </button>
          )
        ))}
    </div>
  );
}

/** 미리 보기 글: 자른 자리에 말줄임표를 붙인다 */
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t);

/** 1단계: 고칠 글 고르기 */
function PickStep({ goal, draft, setDraft }: { goal: Goal; draft: Draft; setDraft: (d: Draft) => void }) {
  const j = useJourney();
  const mine = (goal.formRewrite?.items ?? []).filter((it) => it.text.trim());
  const others = j.goals.filter((g) => g.id !== goal.id);
  const past = useMemo(() => findPastAnswers(others, draft.question, 4, j.profile.pastLetters), [others, draft.question, j.profile.pastLetters]);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const noPosting = !goal.postingText.trim() && !goal.research;

  return (
    <div className="cover-letter">
      {/* 경험 카드가 거의 없으면 회사가 보는 것마다 "대화로 찾아보기"만 뜬다. 예전 자소서에서 한 번에 뽑는 길을 먼저 권한다 */}
      {j.cards.length <= 1 && (
        <a href={`#/me/import/${goal.id}`} className="card card--link discover-cta tl-import">
          <FileText size={22} aria-hidden />
          <span>
            <strong>예전 자소서로 경험 카드 만들기</strong>
            <span className="muted small"> 다른 회사에 낸 자소서를 한꺼번에 넣으면 경험 카드가 생겨요. 카드가 있어야 글에 없는 경험도 꺼내 쓸 수 있어요.</span>
          </span>
        </a>
      )}
      <section className="fr-step">
        <h2>1. 고칠 글 고르기</h2>
        {mine.length > 0 && (
          <>
            <p className="small muted">{goal.company} 양식에 쓴 답</p>
            <div className="tl-picks">
              {mine.map((it) => (
                <button
                  key={it.id}
                  className={`tl-pick ${draft.formItemId === it.id ? 'on' : ''}`}
                  onClick={() => set({ question: it.question, limit: it.limit ? String(it.limit) : '', unit: it.unit, original: it.text, formItemId: it.id })}
                >
                  <strong>{it.question}</strong>
                  <span className="small muted">{clip(it.text, 60)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <textarea rows={2} value={draft.question} placeholder="문항 (선택). 예) 지원 동기를 적어 주세요" onChange={(e) => set({ question: e.target.value })} aria-label="문항" />
        <div className="row">
          <input className="cover-limit" inputMode="numeric" value={draft.limit} placeholder="글자 수 (없으면 비워 두기)" aria-label="글자 수 제한" onChange={(e) => set({ limit: e.target.value.replace(/\D/g, '') })} />
          <div className="seg" role="group" aria-label="글자 수 세는 법">
            {(['withSpaces', 'withoutSpaces'] as const).map((u) => (
              <button key={u} className={draft.unit === u ? 'on' : ''} aria-pressed={draft.unit === u} onClick={() => set({ unit: u })}>
                {u === 'withSpaces' ? '공백 포함' : '공백 제외'}
              </button>
            ))}
          </div>
        </div>
        {past.length > 0 && (
          <>
            <p className="small muted">{draft.question.trim() ? '다른 회사에 쓴 비슷한 문항' : '다른 회사에 쓴 답'}</p>
            <div className="tl-picks">
              {past.map((a) => (
                <button key={`${a.letterId ?? a.goalId}-${a.question}-${a.text.slice(0, 20)}`} className="tl-pick" onClick={() => set({ question: draft.question || a.question, original: a.text, formItemId: undefined })}>
                  <strong>
                    {a.company} <span className="muted">{a.question}</span>
                  </strong>
                  <span className="small muted">{clip(a.text, 60)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        <textarea rows={9} value={draft.original} placeholder="고칠 자소서 글을 붙여 넣거나 위에서 골라 주세요" onChange={(e) => set({ original: e.target.value, formItemId: undefined })} aria-label="고칠 글" />
        {draft.original.trim() && <Count text={draft.original} limit={Number(draft.limit) || 0} unit={draft.unit} />}
      </section>
      {noPosting && (
        <p className="small muted">
          공고 원문이 있으면 하는 일과 우대사항까지 맞춰 볼 수 있어요. <a href={`#/goal/${goal.id}/posting`}>공고 원문 넣기</a>
        </p>
      )}
      {j.cards.length <= 1 && (
        <p className="small muted">
          예전 자소서가 없으면 <a href={`#/me/discover/doc/${goal.id}`}>대화로 경험 찾기</a>로 카드를 만들 수 있어요.
        </p>
      )}
    </div>
  );
}

/** 2~4단계: 회사가 보는 것, 고칠 곳, 고친 글. resume이면 이력서 줄 (새 줄은 줄을 바꿔 넣고, 찌를 곳 지도로 잇지 않는다) */
function LetterView({ goal, letter, onChange, update, onRemove, resume = false }: { goal: Goal; letter: TailoredLetter; onChange: (l: TailoredLetter) => void; update: (patch: Partial<Goal>) => void; onRemove: () => void; resume?: boolean }) {
  const { targets, edits } = letter.review;
  const byId = new Map(targets.map((t) => [t.id, t]));
  // 안 보이는 것부터, 같은 묶음 안에서는 자격요건, 우대사항, 인재상, 하는 일 순서로 (서류에서 먼저 보는 것부터)
  const pick = (status: TailorTarget['status']) => targets.filter((t) => t.status === status).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const formItem = letter.formItemId ? goal.formRewrite?.items.find((it) => it.id === letter.formItemId) : undefined;
  const [put, setPut] = useState(false);

  const toggle = (id: string) => {
    const accepted = letter.accepted.includes(id) ? letter.accepted.filter((x) => x !== id) : [...letter.accepted, id];
    const { text, skipped } = applyTailorEdits(letter.original, edits, accepted, { lines: resume });
    if (skipped.length) toast('넣지 못한 고침이 있어요', '다른 고침과 같은 문장을 바꿔서 그래요');
    onChange({ ...letter, accepted, text, updatedAt: new Date().toISOString() });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(letter.text);
      toast('복사했어요', '지원서 칸에 붙여 넣으면 돼요');
    } catch {
      toast('복사하지 못했어요', '글을 길게 눌러 직접 복사해 주세요');
    }
  };

  return (
    <div className="cover-letter">
      {letter.question && <strong className="cover-q">{letter.question}</strong>}

      <section className="fr-step">
        <h2>2. {withJosa(goal.company, '이', '가')} 보는 것</h2>
        <TargetGroup title="아직 글에 없어요" tone="missing" list={pick('missing')} goal={goal} />
        <TargetGroup title="조금 더 보여 주면 좋아요" tone="weak" list={pick('weak')} goal={goal} />
        {pick('shown').length > 0 && (
          <details className="tl-more">
            <summary className="small">글에 잘 보이는 것 {pick('shown').length}개</summary>
            <TargetGroup title="글에 잘 보여요" tone="shown" list={pick('shown')} goal={goal} />
          </details>
        )}
      </section>

      <section className="fr-step">
        <h2>3. 고칠 곳</h2>
        {edits.length === 0 && <p className="small">지금 글로도 {withJosa(goal.company, '이', '가')} 보는 것이 잘 보여서 따로 고칠 곳이 없어요.</p>}
        {edits.map((e) => (
          <EditRow key={e.id} edit={e} target={byId.get(e.target)} on={letter.accepted.includes(e.id)} onToggle={() => toggle(e.id)} resume={resume} />
        ))}
      </section>

      <section className="fr-step">
        <h2>4. {resume ? '고친 이력서' : '고친 글'}</h2>
        <LetterText key={letter.updatedAt} letter={letter} onSave={(text) => onChange({ ...letter, text, updatedAt: new Date().toISOString() })} />
        <div className="row fr-actions">
          <button className="btn btn--primary btn--sm" disabled={!letter.text.trim()} onClick={() => void copy()}>
            <Copy size={15} /> 복사
          </button>
          {formItem && (
            <button className="btn btn--ghost btn--sm" onClick={() => setPut(true)}>
              <FilePlus2 size={15} /> 양식 답으로 넣기
            </button>
          )}
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => onChange({ ...letter, text: letter.original, accepted: [], updatedAt: new Date().toISOString() })}
          >
            <RotateCcw size={15} /> 처음 글로 되돌리기
          </button>
          <button className="btn btn--ghost btn--sm" onClick={onRemove}>
            <X size={15} /> 지우기
          </button>
        </div>
        {put && formItem && (
          <div className="tl-confirm">
            <p className="small">양식의 "{formItem.question.slice(0, 30)}" 답을 고친 글로 바꿀까요?</p>
            <div className="row">
              <button className="btn btn--ghost btn--sm" onClick={() => setPut(false)}>
                그만두기
              </button>
              <button
                className="btn btn--primary btn--sm"
                onClick={() => {
                  const before = goal.formRewrite!;
                  const items = before.items.map((it) => (it.id === formItem.id ? { ...it, text: letter.text } : it));
                  update({ formRewrite: { items, updatedAt: new Date().toISOString() } });
                  setPut(false);
                  toast('양식 답을 바꿨어요', '자소서 쓰기에서 볼 수 있어요', { ms: 6000, action: { label: '되돌리기', run: () => update({ formRewrite: before }) } });
                }}
              >
                바꾸기
              </button>
            </div>
          </div>
        )}
        <p className="muted small">{resume ? `${goal.company}용으로만 남아요. 표준 이력서는 그대로예요.` : '이 목표에 저장돼요. 다른 회사 자소서를 쓸 때 다시 찾아 쓸 수 있어요.'}</p>
      </section>
      {!resume && (
        <a className="card card--link probe-entry" href={`#/goal/${goal.id}/probe/tailor-${letter.id}`}>
          <Crosshair size={20} aria-hidden />
          <span>
            <strong>고친 글에서 면접관이 찌를 곳 보기</strong>
            <span className="small muted"> 면접관이 파고들 문장에 밑줄을 쳐 드려요. 고칠수록 찌를 곳이 줄어요.</span>
          </span>
        </a>
      )}
    </div>
  );
}

/** 회사가 보는 것 한 묶음. 안 보이는 것은 꺼내 쓸 경험 카드를 함께 보여 준다 */
function TargetGroup({ title, tone, list, goal }: { title: string; tone: 'shown' | 'weak' | 'missing'; list: TailorTarget[]; goal: Goal }) {
  const j = useJourney();
  if (!list.length) return null;
  // 카드가 거의 없으면 대화보다 예전 자소서에서 한 번에 뽑는 길이 빠르다
  const few = j.cards.length <= 1;
  return (
    <div className={`tl-group tl-group--${tone}`}>
      <p className="tl-group-title small">
        {tone === 'shown' ? <Check size={14} /> : <ArrowRight size={14} />} {title}
      </p>
      <ul>
        {list.map((t) => (
          <li key={t.id}>
            <span className="tl-label">
              {t.label} <span className="tl-kind">{TAILOR_KIND_TEXT[t.kind]}</span>
            </span>
            {t.myQuote && <span className="tl-quote small">"{t.myQuote}"</span>}
            {tone !== 'shown' &&
              (t.card ? (
                <span className="small tl-card">
                  '{t.card}' 경험에서 {t.angle || '이 부분'}을 꺼내 볼 수 있어요
                </span>
              ) : (
                <span className="small muted">
                  내 경험 카드에는 아직 없어요.{' '}
                  {few ? (
                    <a href={`#/me/import/${goal.id}`}><FileText size={12} /> 예전 자소서에서 찾기</a>
                  ) : (
                    <a href={`#/me/discover/doc/${goal.id}`}><MessageCircle size={12} /> 대화로 찾아보기</a>
                  )}
                </span>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function EditRow({ edit, target, on, onToggle, resume = false }: { edit: TailorEdit; target?: TailorTarget; on: boolean; onToggle: () => void; resume?: boolean }) {
  return (
    <div className={`tl-edit ${on ? 'on' : ''}`}>
      {target && (
        <span className="tl-kind">
          {TAILOR_KIND_TEXT[target.kind]} {target.label}
        </span>
      )}
      {edit.original ? <del className="small muted">{edit.original}</del> : <span className="small muted">{resume ? '새 줄 넣기' : '새 문장 넣기'}</span>}
      <ins>{edit.revised}</ins>
      <span className="small">{edit.why}</span>
      {edit.card && <span className="small muted">'{edit.card}' 경험에서 꺼냈어요</span>}
      <button className={`btn btn--sm ${on ? 'btn--ghost' : 'btn--primary'}`} aria-pressed={on} onClick={onToggle}>
        {on ? (
          <>
            <X size={14} /> 빼기
          </>
        ) : (
          <>
            <Plus size={14} /> 넣기
          </>
        )}
      </button>
    </div>
  );
}

/** 고치는 동안은 화면에만 두고, 칸을 벗어날 때 저장한다 */
function LetterText({ letter, onSave }: { letter: TailoredLetter; onSave: (text: string) => void }) {
  const [text, setText] = useState(letter.text);
  return (
    <>
      <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== letter.text && onSave(text)} aria-label="고친 글" />
      <Count text={text} limit={letter.limit} unit={letter.unit} hint />
    </>
  );
}

function Count({ text, limit, unit, hint = false }: { text: string; limit: number; unit: CharUnit; hint?: boolean }) {
  const c = countChars(text);
  const used = c[unit];
  const over = limit > 0 && used > limit;
  const unitName = unit === 'withSpaces' ? '공백 포함' : '공백 제외';
  return (
    <span className="small fr-count">
      <span className={unit === 'withSpaces' ? 'fr-unit' : 'muted'}>공백 포함 {c.withSpaces.toLocaleString()}자</span>
      <span className={unit === 'withoutSpaces' ? 'fr-unit' : 'muted'}>공백 제외 {c.withoutSpaces.toLocaleString()}자</span>
      {limit > 0 && <span className={over ? 'cover-over' : 'muted'}>{over ? `${(used - limit).toLocaleString()}자 줄여야 해요` : `${unitName} ${limit.toLocaleString()}자까지`}</span>}
      {hint && limit > 0 && used > 0 && used < limit * 0.7 && <span className="tl-room">{(limit - used).toLocaleString()}자가 남았어요. 아직 글에 없는 경험을 더 넣어 보세요.</span>}
    </span>
  );
}
