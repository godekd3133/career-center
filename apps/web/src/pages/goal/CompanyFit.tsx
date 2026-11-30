import { ArrowLeft, Check, Copy, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import {
  companyFitArgs,
  fitLegacyOpening,
  fitNeedGroups,
  fitProgress,
  fitQuests,
  fitStepsDone,
  fitTodoQuest,
  fitTodoTaken,
  FIT_STEPS,
  QUEST_CATEGORY_LABEL,
  withJosa,
  type CompanyFitDoc,
  type FitNeed,
  type FitTodo,
  type Goal,
  type Quest,
} from '@cc/core';
import { api } from '../../lib/api.ts';
import { uid, useSettings } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { toast } from '../../lib/celebrate.ts';
import { InlineWaiting } from '../../components/Waiting.tsx';
import { useBusy } from '../../lib/useBusy.ts';
import { QuestCard } from './PrepareStage.tsx';
import { CompleteQuest } from './CompleteQuest.tsx';
import './companyFit.css';

const FROM_LABEL: Record<FitNeed['from'], string> = { posting: '공고', trait: '인재상', role: '직무' };
const REF_LABEL: Record<FitNeed['mineRef']['kind'], string> = { card: '경험 카드', skill: '기술', cert: '자격증', portfolio: '포트폴리오', none: '' };

/**
 * 이 회사에 맞추기 (#/goal/<id>/fit).
 * 1. 회사가 바라는 것과 내 스펙을 견줘 맞는 점과 모자란 점 보기
 * 2. 모자란 곳을 채울 추천 할 일 중 골라 담기
 * 3. 담은 할 일은 이 목표의 준비 과제가 되어, 여기와 목표 화면 준비하기에서 끝낸 만큼 진행도가 오른다
 */
export function CompanyFitPage({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const doc = goal.fit;
  const plan = doc?.plan;
  const stepsDone = fitStepsDone(doc, goal.id, j.quests);
  const hasMine = j.cards.length > 0 || j.profile.skills.length > 0 || (j.profile.certifications ?? []).length > 0 || !!j.profile.portfolioText.trim();

  const start = () =>
    run(async (signal) => {
      const result = await api.companyFit({ provider: settings.provider, ...companyFitArgs(goal, j.cards, j.profile) }, signal);
      // 예전에 쓴 첫 문단과 고른 이야기는 그대로 남긴다
      const next: CompanyFitDoc = { ...(doc ?? {}), plan: result, updatedAt: new Date().toISOString() };
      update({ fit: next });
    });

  return (
    <div className="page narrow company-fit">
      <a href={`#/goal/${goal.id}`} className="back small">
        <ArrowLeft size={16} /> {goal.company}
      </a>
      <h1>이 회사에 맞추기</h1>
      <p className="muted">{withJosa(goal.company, '이', '가')} 바라는 것과 내 스펙을 견줘 볼게요. 모자란 곳을 채울 할 일을 골라 담으면, 끝낸 만큼 진행도가 올라가요.</p>

      <ol className="cf-steps" aria-label="순서">
        {FIT_STEPS.map((s, i) => (
          <li key={s.key} className={stepsDone.includes(s.key) ? 'done' : ''}>
            {stepsDone.includes(s.key) ? <Check size={14} strokeWidth={3} aria-label="끝냄" /> : <span className="cf-step-no">{i + 1}</span>}
            {s.title}
          </li>
        ))}
      </ol>

      {!goal.research ? (
        <div className="cf-box">
          <p className="small">회사 알아보기가 끝나야 시작할 수 있어요. 목표 화면을 열면 알아서 시작해요.</p>
          <a className="btn btn--sm" href={`#/goal/${goal.id}/research`}>
            회사 알아보기 보기
          </a>
        </div>
      ) : !plan ? (
        <>
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="회사가 바라는 것과 내 스펙을 견줘 보고 있어요. 30초쯤 걸려요." onCancel={() => cancel()} />
          ) : (
            <button className="btn btn--primary" onClick={start}>
              <Sparkles size={16} /> 나와 견줘 보기
            </button>
          )}
          {!hasMine && (
            <p className="small muted">
              경험 카드나 기술을 적어 두면 더 잘 견줘 드려요. <a href={`#/me/discover/doc/${goal.id}`}>대화로 경험 찾기</a>
            </p>
          )}
        </>
      ) : (
        <FitPlanView goal={goal} doc={doc} />
      )}

      {fitLegacyOpening(doc) && <LegacyOpening text={fitLegacyOpening(doc)} chosen={doc?.chosen ?? ''} />}

      {plan && (
        <div className="cf-again">
          {error && <div className="alert">{error}</div>}
          {busy ? (
            <InlineWaiting text="다시 견줘 보고 있어요." onCancel={() => cancel()} />
          ) : (
            <button className="link-btn small" onClick={start}>
              <RotateCcw size={14} /> 다시 견줘 보기 (담은 할 일은 남아요)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FitPlanView({ goal, doc }: { goal: Goal; doc: CompanyFitDoc }) {
  const j = useJourney();
  const plan = doc.plan!;
  const { matches, gaps } = fitNeedGroups(plan);
  const open = plan.todos.filter((t) => !fitTodoTaken(goal.id, t, j.quests));
  const [picked, setPicked] = useState<string[]>(() => open.slice(0, 2).map((t) => t.title));
  const taken = fitQuests(goal.id, j.quests);
  const progress = fitProgress(goal.id, j.quests);
  const toggle = (t: FitTodo) => setPicked((p) => (p.includes(t.title) ? p.filter((x) => x !== t.title) : [...p, t.title]));
  const pickedOpen = open.filter((t) => picked.includes(t.title));

  const add = () => {
    if (!pickedOpen.length) return;
    const now = new Date();
    const fresh = pickedOpen.map((t) => fitTodoQuest(t, goal.id, plan, uid(), now));
    j.setQuests((list) => [...list, ...fresh]);
    setPicked([]);
    toast(`할 일 ${fresh.length}개를 담았어요`, '목표 화면 준비하기에도 같이 보여요');
  };
  const setQuest = (id: string, patch: Partial<Quest>) => j.setQuests((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));

  return (
    <div className="cf-plan">
      <section className="cf-box">
        <h2>맞는 점</h2>
        {matches.length === 0 ? (
          <p className="small muted">내 자료에서 바로 이어지는 것을 아직 찾지 못했어요. 경험 카드를 더 적어 두면 다시 견줘 볼 수 있어요.</p>
        ) : (
          <ul className="cf-needs">
            {matches.map((n) => (
              <NeedRow key={n.need} n={n} side="mine" />
            ))}
          </ul>
        )}
      </section>

      <section className="cf-box">
        <h2>모자란 점</h2>
        {gaps.length === 0 ? (
          <p className="small muted">회사가 바라는 것을 내 자료가 다 채우고 있어요.</p>
        ) : (
          <ul className="cf-needs">
            {gaps.map((n) => (
              <NeedRow key={n.need} n={n} side="missing" />
            ))}
          </ul>
        )}
      </section>

      <section className="cf-box">
        <h2>추천 할 일</h2>
        {plan.todos.length === 0 ? (
          <p className="small muted">추천할 할 일이 없어요. 다시 견줘 보거나 목표 화면의 준비하기를 봐 주세요.</p>
        ) : open.length === 0 ? (
          <p className="small muted">추천 할 일을 모두 담았어요.</p>
        ) : (
          <>
            <p className="small muted">해 볼 것을 골라 담아 주세요. 여러 개 골라도 돼요.</p>
            <div className="cf-todos" role="group" aria-label="추천 할 일">
              {open.map((t) => {
                const on = picked.includes(t.title);
                return (
                  <button key={t.title} className={`cf-todo ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(t)}>
                    <span className="cf-check" aria-hidden>
                      {on && <Check size={14} strokeWidth={3} />}
                    </span>
                    <span className="cf-todo-body">
                      <span className="cf-todo-meta small">
                        <span className="cf-chip">{QUEST_CATEGORY_LABEL[t.category]}</span>
                        {t.effort && <span>{t.effort}</span>}
                        <span>{t.round} 대비</span>
                      </span>
                      <strong>{t.title}</strong>
                      {t.why && <span className="small muted">{t.why}</span>}
                      {t.need && <span className="small cf-fills">채우는 곳: {t.need}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            <button className="btn btn--primary cf-add" disabled={!pickedOpen.length} onClick={add}>
              <Plus size={16} /> {pickedOpen.length ? `고른 ${pickedOpen.length}개 담기` : '할 일을 골라 주세요'}
            </button>
          </>
        )}
      </section>

      {taken.length > 0 && (
        <section className="cf-box cf-track">
          <div className="cf-track-head">
            <h2>담은 할 일</h2>
            <strong className="cf-count">
              {progress.done}/{progress.total}
            </strong>
          </div>
          <div className="cf-bar" role="progressbar" aria-label="담은 할 일 진행도" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
            <i style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
          </div>
          <p className="small muted">{progress.done === progress.total ? '담은 할 일을 다 끝냈어요. 다시 견줘 보면 채운 곳이 보여요.' : `${progress.total - progress.done}개 남았어요. 결과물을 내면 끝나요.`}</p>
          <div className="quests">
            {taken
              .slice()
              .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done'))
              .map((q) =>
                q.status === 'done' ? (
                  <div key={q.id} className="cf-done">
                    <Check size={18} strokeWidth={3} className="inline-ok" />
                    <strong>{q.title}</strong>
                  </div>
                ) : (
                  <QuestCard key={q.id} q={q}>
                    <div className="quest-actions">
                      <CompleteQuest goal={goal} q={q} onDone={(patch) => setQuest(q.id, patch)} />
                      <button className="btn btn--ghost btn--sm" onClick={() => setQuest(q.id, { status: 'dropped' })}>
                        빼기
                      </button>
                    </div>
                  </QuestCard>
                ),
              )}
          </div>
          <a className="small" href={`#/goal/${goal.id}/prepare`}>
            목표 화면 준비하기에서 보기
          </a>
        </section>
      )}
    </div>
  );
}

function NeedRow({ n, side }: { n: FitNeed; side: 'mine' | 'missing' }) {
  return (
    <li className={`cf-need cf-need--${n.status}`}>
      <span className="cf-need-head">
        <strong>{n.need}</strong>
        <span className="cf-chip">{FROM_LABEL[n.from]}</span>
        {n.status === 'partial' && <span className="cf-chip cf-chip--partial">조금 모자라요</span>}
      </span>
      {side === 'mine' ? (
        <span className="small">
          {n.mineRef.kind !== 'none' && (
            <span className="cf-ref">
              {REF_LABEL[n.mineRef.kind]} {n.mineRef.name}
            </span>
          )}
          {n.mine}
        </span>
      ) : (
        <span className="small">{n.missing}</span>
      )}
      {n.quote && <span className="small muted cf-quote">"{n.quote}"</span>}
    </li>
  );
}

/** 예전 흐름에서 직접 쓴 첫 문단. 지우지 않고 보여 준다 */
function LegacyOpening({ text, chosen }: { text: string; chosen: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('복사했어요', '지원서 칸에 붙여 넣으면 돼요');
    } catch {
      toast('복사하지 못했어요', '글을 길게 눌러 직접 복사해 주세요');
    }
  };
  return (
    <section className="cf-box cf-legacy">
      <h2>예전에 쓴 첫 문단</h2>
      {chosen && <p className="small muted">고른 이야기: {chosen}</p>}
      <p className="small cf-legacy-text">{text}</p>
      <button className="btn btn--ghost btn--sm" onClick={() => void copy()}>
        <Copy size={15} /> 복사
      </button>
    </section>
  );
}
