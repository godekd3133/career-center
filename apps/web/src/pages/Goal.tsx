import { confetti, toast } from '../lib/celebrate.ts';
import { ArrowLeft, Check, ExternalLink, Mic } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  digestProfile,
  applyQuestToGaps,
  gapChange,
  joinWithJosa,
  inResume,
  toggleResume,
  finalizeRoadmap,
  practiceQuestFor,
  QUEST_CATEGORY_LABEL,
  topWeaknesses,
  type Experience,
  type Goal,
  type InterviewTarget,
  type Quest,
} from '@cc/core';
import { api } from '../lib/api.ts';
import { saveSession, uid, useSettings } from '../lib/store.ts';
import { useJourney, currentStage, stageProgress, STAGES, type StageKey } from '../lib/journey.ts';
import { go } from '../lib/router.ts';
import { InsightView } from '../components/InsightView.tsx';
import { Coach } from '../components/Character.tsx';
import { InterviewDay } from '../components/InterviewDay.tsx';
import { DemoNote } from '../components/DemoNote.tsx';
import { PracticeArea } from '../components/PracticeArea.tsx';

export function GoalPage({ goalId }: { goalId: string }) {
  const j = useJourney();
  const goal = j.goals.find((g) => g.id === goalId);
  const [open, setOpen] = useState<StageKey | null>(null);
  const quests = j.quests.filter((q) => q.goalId === goalId);
  const sessions = j.sessions.filter((s) => s.goalId === goalId);
  // 연습 과제는 담은 뒤 이 회사 모의면접을 하면 자동으로 끝난다
  useEffect(() => {
    const pending = quests.filter((q) => q.category === 'practice' && q.status === 'accepted');
    if (!pending.length) return;
    const done = pending
      .map((q) => ({ q, s: sessions.find((x) => x.answers.length > 0 && Date.parse(x.createdAt) >= Date.parse(q.createdAt)) }))
      .filter((x) => x.s);
    if (!done.length) return;
    j.setQuests((list) =>
      list.map((q) => {
        const hit = done.find((d) => d.q.id === q.id);
        return hit ? { ...q, status: 'done', doneAt: new Date().toISOString(), submission: { kind: 'practice', sessionId: hit.s!.id } } : q;
      }),
    );
  }, [quests.length, sessions.length]);
  if (!goal)
    return (
      <div className="page">
        <p>목표를 찾을 수 없어요.</p>
        <a href="#/goals">목표 목록으로</a>
      </div>
    );

  const counts = {
    questsDone: quests.filter((q) => q.status === 'done').length,
    questsActive: quests.filter((q) => q.status === 'accepted').length,
    sessionsDone: sessions.filter((s) => s.answers.length).length,
  };
  const now = currentStage(goal, counts);
  const progress = stageProgress(goal, counts);
  const shown = open ?? now;
  const updateGoal = (patch: Partial<Goal>) => j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)));
  const dday = goal.interviewDate ? Math.ceil((Date.parse(goal.interviewDate) - Date.now()) / 86400000) : null;

  const summary: Record<StageKey, string> = {
    research: goal.research?.talentTraits.length ? `${joinWithJosa(goal.research.talentTraits.slice(0, 3).map((t) => t.trait), '을', '를')} 중요하게 봐요` : '',
    compare: goal.roadmap ? `채운 곳 ${goal.roadmap.gaps.filter((g) => g.coverage === 'covered').length}개, 채울 곳 ${goal.roadmap.gaps.filter((g) => g.coverage !== 'covered').length}개` : '',
    prepare: quests.length ? `과제 ${counts.questsDone}개 끝, ${counts.questsActive}개 진행 중` : '',
    practice: counts.sessionsDone ? `모의면접 ${counts.sessionsDone}번 했어요` : '',
    interview: dday !== null ? (dday > 0 ? `면접까지 ${dday}일` : dday === 0 ? '오늘 면접이에요' : '면접을 봤어요') : '',
  };

  return (
    <div className="page narrow">
      <a href="#/goals" className="back small">
        <ArrowLeft size={16} /> 목표
      </a>
      <div className="goal-head">
        <h1>{goal.company}</h1>
        <span className="muted">{goal.role}</span>
        {dday !== null && dday >= 0 && <span className="dday">{dday === 0 ? 'D-Day' : `D-${dday}`}</span>}
      </div>
      {goal.posting && (
        <p className="small muted goal-posting">
          {goal.posting.source} 공고{goal.posting.deadline ? `, ${goal.posting.deadline} 마감` : ''}.{' '}
          <a href={goal.posting.url} target="_blank" rel="noreferrer">
            원문 보기
          </a>
        </p>
      )}
      <DemoNote what="이 회사 인재상과 공고에 맞춘 과제와 질문을 받아요" />

      <ol className="journey">
        {STAGES.map((s, i) => {
          // 끝난 단계만 초록 체크, 결과는 있지만 할 일이 남은 단계는 하는 중으로 따로 보여 준다
          const state = s.key === now ? 'now' : progress[s.key] === 'done' ? 'done' : progress[s.key] === 'doing' ? 'doing' : 'next';
          const isOpen = shown === s.key;
          return (
            <li key={s.key} className={`stage stage--${state} ${isOpen ? 'open' : ''}`}>
              <button className="stage-head" onClick={() => setOpen(isOpen ? null : s.key)} aria-expanded={isOpen}>
                <span className="stage-dot">{state === 'done' ? <Check size={26} strokeWidth={3.5} /> : i + 1}</span>
                <span className="stage-title">
                  <strong>{s.title}</strong>
                  <span className="muted small">
                    {state === 'doing' && <span className="stage-doing">하는 중</span>}
                    {summary[s.key] || s.hint}
                  </span>
                </span>
              </button>
              {isOpen && (
                <div className="stage-body">
                  {s.key === 'research' && (
                    <ResearchStage
                      goal={goal}
                      onDone={(research) => {
                        updateGoal({ research });
                        // 결과를 먼저 읽을 수 있게 ①을 펼친 채로 둔다
                        setOpen('research');
                      }}
                      onPosting={(postingText) => updateGoal({ postingText })}
                      onNext={() => setOpen('compare')}
                    />
                  )}
                  {s.key === 'compare' && <CompareStage goal={goal} cards={j.cards} onDone={(roadmap, newQuests) => {
                    updateGoal({ roadmap });
                    j.setQuests((list) => [...list.filter((q) => !(q.goalId === goal.id && q.status === 'suggested')), ...newQuests]);
                    setOpen('prepare');
                  }} />}
                  {s.key === 'prepare' && <PrepareStage goal={goal} quests={quests} />}
                  {s.key === 'practice' && <PracticeArea goal={goal} update={updateGoal} makeTarget={(extra) => targetOf(goal, extra)} />}
                  {s.key === 'interview' && <InterviewDay goal={goal} update={updateGoal} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ───────── ① 회사 알아보기 ─────────

function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const run = async (fn: (signal: AbortSignal) => Promise<void>) => {
    ctrl.current = new AbortController();
    setBusy(true);
    setError('');
    try {
      await fn(ctrl.current.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, cancel: () => ctrl.current?.abort() };
}

function Waiting({ text, onCancel }: { text: string; onCancel: () => void }) {
  return (
    <div className="waiting">
      <Coach pose="think" size={80} />
      <div className="loader small" />
      <p>{text}</p>
      <button className="btn btn--ghost btn--sm" onClick={onCancel}>
        그만두기
      </button>
    </div>
  );
}

function targetOf(goal: Goal, extra: Partial<InterviewTarget> = {}): InterviewTarget {
  // 실제 면접에서 받은 질문(복기)도 기출로 함께 넘긴다
  const debriefQs = (goal.debriefs ?? []).flatMap((d) => d.questions.map((q) => `${q.text} (${d.round}에서 실제로 받은 질문)`));
  const extraNotes = [goal.extraNotes, ...debriefQs].filter(Boolean).join('\n');
  return { company: goal.company, role: goal.role, jobPostingText: goal.postingText, extraNotes, interviewType: 'mixed', questionCount: 6, ...extra };
}

function ResearchStage({ goal, onDone, onPosting, onNext }: { goal: Goal; onDone: (r: NonNullable<Goal['research']>) => void; onPosting: (text: string) => void; onNext: () => void }) {
  const [paste, setPaste] = useState('');
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  const research = () => run(async (signal) => onDone(await api.research(settings.provider, targetOf(goal), digestProfile(j.profile), signal)));
  if (busy) return <Waiting text={`${goal.company}의 채용 페이지와 공고를 살펴보고 있어요. 1~2분 걸려요.`} onCancel={cancel} />;
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {goal.research ? (
        <>
          <InsightView insight={goal.research} company={goal.company} />
          <div className="row">
            {!goal.roadmap && (
              <button className="btn btn--primary" onClick={onNext}>
                나와 비교하기로 넘어가기
              </button>
            )}
            <button className="btn btn--ghost btn--sm" onClick={research}>
              다시 알아보기
            </button>
          </div>
        </>
      ) : (
        <>
          <p>회사가 어떤 사람을 찾는지 정리하면, 이후 질문과 과제가 모두 이 회사에 맞춰져요.</p>
          {!goal.postingText.trim() && (
            <div className="paste-box">
              <p className="small">
                <b>공고 본문이 아직 없어요.</b> 주요 업무와 자격요건을 붙여 넣으면 공고에 적힌 요건을 꼭 필요한 것으로 짚어 드려요.
                {goal.posting && (
                  <>
                    {' '}
                    <a href={goal.posting.url} target="_blank" rel="noreferrer">
                      원문 열기
                    </a>
                  </>
                )}
              </p>
              <textarea rows={4} value={paste} placeholder="공고 본문을 붙여 넣어 주세요" onChange={(e) => setPaste(e.target.value)} />
              {paste.trim().length > 20 && (
                <button className="btn btn--sm" onClick={() => onPosting(paste.trim())}>
                  공고 저장하기
                </button>
              )}
            </div>
          )}
          <button className="btn btn--primary" onClick={research}>
            {goal.company} 알아보기
          </button>
        </>
      )}
    </>
  );
}

// ───────── ② 나와 비교하기 ─────────

const COVERAGE_LABEL = { covered: '채웠어요', weak: '조금 약해요', none: '비어 있어요' } as const;

function cardSummary(c: Experience) {
  return [c.situation, c.action, c.result].filter(Boolean).join(' / ').slice(0, 300);
}

function CompareStage({ goal, cards, onDone }: { goal: Goal; cards: Experience[]; onDone: (roadmap: NonNullable<Goal['roadmap']>, quests: Quest[]) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  if (!goal.research) return <p className="muted">회사부터 알아보면 비교할 수 있어요.</p>;
  const compare = () =>
    run(async (signal) => {
      const plan = await api.roadmap(
        {
          provider: settings.provider,
          goal: { company: goal.company, role: goal.role, postingText: goal.postingText },
          insight: goal.research!,
          cards: cards.map((c) => ({ title: c.title, summary: cardSummary(c) })),
          weaknesses: topWeaknesses(j.weakness, 3).map((w) => w.label),
        },
        signal,
      );
      const { roadmap, quests } = finalizeRoadmap(plan, goal, cards, uid);
      onDone(roadmap, quests);
    });
  if (busy) return <Waiting text="공고 요건과 내 경험 카드를 하나씩 맞춰 보고 있어요." onCancel={cancel} />;
  const titleOf = (id: string) => cards.find((c) => c.id === id)?.title;
  return (
    <>
      {error && <div className="alert">{error}</div>}
      {cards.length === 0 && (
        <div className="note">
          경험 카드가 아직 없어요. 비교는 할 수 있지만, <a href="#/me/discover">대화로 경험 찾기</a>를 먼저 하면 훨씬 정확해요.
        </div>
      )}
      {goal.roadmap ? (
        <>
          <p className="muted small">공고 문장이 실제로 원하는 것을 풀어 보고, 내 경험과 맞춰 봤어요.</p>
          <ul className="gaps">
            {goal.roadmap.gaps.map((g) => (
              <li key={g.target} className={`gap gap--${g.coverage}`}>
                {g.sourceQuote && <div className="quote small">“{g.sourceQuote}”</div>}
                <div className="gap-head">
                  {g.tier === 'required' && <span className="badge badge--req">필수</span>}
                  <strong>{g.meaning || g.target}</strong>
                  <span className={`cov cov--${g.coverage}`}>{COVERAGE_LABEL[g.coverage]}</span>
                </div>
                {g.cardIds.length > 0 ? (
                  <div className="small">내 경험: {g.cardIds.map(titleOf).filter(Boolean).join(', ')}</div>
                ) : (
                  <div className="small muted">아직 보여 줄 경험이 없어요</div>
                )}
              </li>
            ))}
          </ul>
          <button className="btn btn--ghost btn--sm" onClick={compare}>
            경험이 늘었으면 다시 비교하기
          </button>
        </>
      ) : (
        <button className="btn btn--primary" onClick={compare}>
          내 경험과 비교하기
        </button>
      )}
    </>
  );
}

// ───────── ③ 준비하기 ─────────

function PrepareStage({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const setQuest = (id: string, patch: Partial<Quest>) => j.setQuests((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const ROUND_ORDER = { 서류: 0, 인적성: 1, 면접: 2 } as const;
  const byRound = (a: Quest, b: Quest) => (a.tier === b.tier ? (ROUND_ORDER[a.round ?? '면접'] - ROUND_ORDER[b.round ?? '면접']) : a.tier === 'required' ? -1 : 1);
  const suggested = quests.filter((q) => q.status === 'suggested').sort(byRound);
  const active = quests.filter((q) => q.status === 'accepted');
  const done = quests.filter((q) => q.status === 'done');
  const weak = topWeaknesses(j.weakness, 2).filter((w) => !quests.some((q) => q.weaknessKey === w.key && q.status !== 'dropped'));

  const addPractice = (key: string) => {
    const w = j.weakness[key];
    const p = practiceQuestFor(w);
    j.setQuests((list) => [...list, { id: uid(), goalId: goal.id, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
  };

  if (!quests.length && !weak.length) return <p className="muted">나와 비교하기를 하면 채울 과제를 골라 드려요.</p>;
  return (
    <>
      {suggested.length > 0 && (
        <>
          <h3>제안하는 과제</h3>
          <p className="muted small">해 볼 과제를 담아 주세요. 필수는 공고에 적힌 요건이에요.</p>
          <div className="quests">
            {suggested.map((q) => (
              <QuestCard key={q.id} q={q}>
                <div className="row">
                  <button className="btn btn--primary btn--sm" onClick={() => setQuest(q.id, { status: 'accepted' })}>
                    담기
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => setQuest(q.id, { status: 'dropped' })}>
                    이번엔 넘기기
                  </button>
                </div>
              </QuestCard>
            ))}
          </div>
        </>
      )}
      {weak.length > 0 && (
        <>
          <h3>연습하면 좋아질 것</h3>
          <div className="quests">
            {weak.map((w) => {
              const p = practiceQuestFor(w);
              return (
                <div key={w.key} className="quest">
                  <div className="quest-head">
                    <span className="chip static">{QUEST_CATEGORY_LABEL[p.category]}</span>
                    <strong>{p.title}</strong>
                  </div>
                  <p className="small">{p.why}</p>
                  <button className="btn btn--sm" onClick={() => addPractice(w.key)}>
                    담기
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
      {active.length > 0 && (
        <>
          <h3>진행 중</h3>
          <div className="quests">
            {active.map((q) => (
              <QuestCard key={q.id} q={q}>
                <CompleteQuest goal={goal} q={q} onDone={(patch) => setQuest(q.id, patch)} />
              </QuestCard>
            ))}
          </div>
        </>
      )}
      {done.length > 0 && (
        <>
          <h3>끝낸 과제</h3>
          <ul className="list">
            {done.map((q) => (
              <li key={q.id}>
                <Check size={16} className="inline-ok" /> {q.title}
                {q.submission && <div className="small muted">{submissionLabel(q)}</div>}
                {q.submission?.kind === 'cert' && <ResumeToggle kind="cert" sourceId={q.submission.name} />}
                {q.cardId && <ResumeToggle kind="experience" sourceId={q.cardId} />}
                {q.cardId && (
                  <a href="#/me/cards" className="small">
                    {' '}
                    경험 카드 보기
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** "이력서에 넣을까요?" 한 번 묻는 버튼. 누른 것만 이력서 초안에 들어간다 */
function ResumeToggle({ kind, sourceId }: { kind: 'cert' | 'experience'; sourceId: string }) {
  const j = useJourney();
  const has = inResume(j.profile, kind, sourceId);
  return (
    <button className={`resume-toggle ${has ? 'on' : ''}`} onClick={() => j.setProfile(toggleResume(j.profile, kind, sourceId))}>
      {has ? '이력서에 들어갔어요' : '이력서에 넣을까요?'}
    </button>
  );
}

function submissionLabel(q: Quest): string {
  const s = q.submission!;
  switch (s.kind) {
    case 'cert':
      return `내가 제출한 자격증: ${s.name}${s.date ? ` (${s.date})` : ''}`;
    case 'portfolio':
      return `내가 제출한 결과물: ${s.url}`;
    case 'experience':
      return '내가 적은 경험으로 카드를 만들었어요';
    case 'study':
      return '배운 것을 정리했어요';
    case 'practice':
      return '모의면접으로 연습했어요';
  }
}

function QuestCard({ q, children }: { q: Quest; children: React.ReactNode }) {
  return (
    <div className={`quest ${q.tier === 'required' ? 'quest--req' : ''}`}>
      <div className="quest-head">
        <span className={`badge ${q.tier === 'required' ? 'badge--req' : 'badge--rec'}`}>{q.tier === 'required' ? '필수' : '권장'}</span>
        <span className="chip static">{QUEST_CATEGORY_LABEL[q.category]}</span>
        {q.round && <span className="chip static">{q.round} 대비</span>}
        <strong>{q.title}</strong>
      </div>
      <p className="small">{q.why}</p>
      {q.doneWhen && <p className="small done-when">끝내려면: {q.doneWhen}</p>}
      <div className="small muted">
        {q.effort && <span>예상 {q.effort}</span>}
        {q.links.map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="quest-link">
            {l.title} <ExternalLink size={13} />
          </a>
        ))}
      </div>
      {children}
    </div>
  );
}

const PROOF_HINT: Record<string, string> = {
  cert: '자격증 이름과 합격일을 적어 주세요.',
  portfolio: '결과물 링크와 내가 맡은 역할을 적어 주세요.',
  experience: '어떤 상황에서 무엇을 했고 어떻게 됐는지 적어 주세요.',
  study: '배운 것을 세 줄로 적어 주세요.',
};

/** 퀘스트 종류에 맞는 결과물을 받고, 경험 카드나 자격증으로 내 정보에 반영한다 */
function CompleteQuest({ goal, q, onDone }: { goal: Goal; q: Quest; onDone: (patch: Partial<Quest>) => void }) {
  const [settings] = useSettings();
  const j = useJourney();
  const [openForm, setOpenForm] = useState(false);
  const [f, setF] = useState({ name: q.title.replace(/\s*(자격증)?\s*따기$/, '').replace(/^"|"$/g, ''), date: '', url: '', summary: '', role: '', period: '', text: '', learned: '' });
  const [draft, setDraft] = useState<Experience | null>(null);
  const { busy, error, run } = useBusy();
  const now = () => new Date().toISOString();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // 갭(공고 해독)도 함께 갱신
  const finish = (patch: Partial<Quest>, card?: Experience) => {
    const doneQuest = { ...q, ...patch } as Quest;
    let change = { covered: 0, improved: 0 };
    if (goal.roadmap) {
      const roadmap = applyQuestToGaps(goal.roadmap, doneQuest, card);
      change = gapChange(goal.roadmap, roadmap);
      j.setGoals((list) => list.map((g) => (g.id === goal.id ? { ...g, roadmap } : g)));
    }
    onDone(patch);
    confetti();
    toast(
      '과제를 끝냈어요!',
      change.covered > 0
        ? `나와 비교하기에서 채운 곳이 ${change.covered}개 늘었어요`
        : change.improved > 0
          ? '비어 있던 곳이 조금 채워졌어요'
          : card
            ? '경험 카드도 생겼어요'
            : '실행력이 올랐어요',
    );
  };

  if (q.category === 'practice')
    return (
      <p className="small muted">
        담은 뒤에 이 회사 모의면접을 한 번 하면 자동으로 끝나요.
      </p>
    );

  const submitCert = () => {
    const certifications = [...(j.profile.certifications ?? []), { name: f.name.trim(), date: f.date, questId: q.id }];
    j.setProfile({ ...j.profile, certifications, updatedAt: now() });
    finish({ status: 'done', doneAt: now(), submission: { kind: 'cert', name: f.name.trim(), date: f.date } });
  };

  const submitStudy = () => finish({ status: 'done', doneAt: now(), result: f.learned, submission: { kind: 'study', learned: f.learned.trim(), url: f.url.trim() } });

  const resultText =
    q.category === 'portfolio'
      ? `결과물: ${f.url}\n한 줄 설명: ${f.summary}\n내 역할: ${f.role}\n기간: ${f.period}`
      : `${f.text}${f.url ? `\n링크: ${f.url}` : ''}`;

  const makeCard = () =>
    run(async () => {
      const d = await api.questCard({ provider: settings.provider, questTitle: q.title, questWhy: q.why, target: q.target, result: resultText, company: goal.company, role: goal.role });
      setDraft({ id: uid(), ...d, period: d.period || f.period, origin: 'quest', questId: q.id, evidenceUrl: f.url.trim() || undefined, createdAt: now() });
    });

  const saveCard = () => {
    if (!draft) return;
    j.setProfile({ ...j.profile, experiences: [...j.profile.experiences, draft], updatedAt: now() });
    const submission =
      q.category === 'portfolio'
        ? ({ kind: 'portfolio', url: f.url.trim(), summary: f.summary, role: f.role, period: f.period } as const)
        : ({ kind: 'experience', text: f.text, url: f.url.trim() } as const);
    finish({ status: 'done', doneAt: now(), result: resultText, cardId: draft.id, submission }, draft);
  };

  if (!openForm)
    return (
      <button className="btn btn--sm" onClick={() => setOpenForm(true)}>
        결과물 내기
      </button>
    );

  if (draft)
    return (
      <div className="card-draft">
        <p className="small muted">면접에서 꺼낼 수 있게 경험 카드로 정리했어요. 고칠 곳이 있으면 고쳐 주세요.</p>
        <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        {(['situation', 'action', 'result'] as const).map((k) => (
          <textarea key={k} rows={2} value={draft[k]} placeholder={{ situation: '상황', action: '내가 한 일', result: '결과' }[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
        ))}
        <button className="btn btn--primary btn--sm" onClick={saveCard}>
          경험 카드로 저장하기
        </button>
      </div>
    );

  const valid =
    q.category === 'cert' ? !!f.name.trim() : q.category === 'portfolio' ? /^https?:\/\//.test(f.url.trim()) && !!f.summary.trim() : q.category === 'study' ? !!f.learned.trim() : !!(f.text.trim() || f.url.trim());

  return (
    <div className="card-draft">
      <p className="small">{PROOF_HINT[q.category]}</p>
      {q.category === 'cert' && (
        <>
          <input value={f.name} placeholder="자격증 이름" onChange={set('name')} />
          <input type="month" value={f.date} onChange={set('date')} aria-label="합격한 달" />
        </>
      )}
      {q.category === 'portfolio' && (
        <>
          <input value={f.url} placeholder="https://github.com/..." onChange={set('url')} />
          <input value={f.summary} placeholder="한 줄 설명" onChange={set('summary')} />
          <div className="grid2">
            <input value={f.role} placeholder="내가 맡은 역할" onChange={set('role')} />
            <input value={f.period} placeholder="기간 (예: 2주)" onChange={set('period')} />
          </div>
        </>
      )}
      {q.category === 'experience' && (
        <>
          <textarea rows={4} value={f.text} placeholder="어떤 상황이었고, 내가 무엇을 했고, 어떻게 됐나요?" onChange={set('text')} />
          <input value={f.url} placeholder="관련 링크 (있으면)" onChange={set('url')} />
        </>
      )}
      {q.category === 'study' && (
        <>
          <textarea rows={3} value={f.learned} placeholder={'1. \n2. \n3. '} onChange={set('learned')} />
          <input value={f.url} placeholder="수료증이나 정리한 글 링크 (있으면)" onChange={set('url')} />
        </>
      )}
      {error && <div className="alert">{error}</div>}
      <div className="row">
        {q.category === 'cert' ? (
          <button className="btn btn--primary btn--sm" disabled={!valid} onClick={submitCert}>
            자격증 추가하기
          </button>
        ) : q.category === 'study' ? (
          <button className="btn btn--primary btn--sm" disabled={!valid} onClick={submitStudy}>
            끝내기
          </button>
        ) : (
          <button className="btn btn--primary btn--sm" disabled={!valid || busy} onClick={makeCard}>
            {busy ? '정리하고 있어요…' : '경험 카드 만들기'}
          </button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={() => setOpenForm(false)}>
          나중에 하기
        </button>
      </div>
      <p className="muted small">내가 낸 결과물은 이 기기에만 저장돼요.</p>
    </div>
  );
}


