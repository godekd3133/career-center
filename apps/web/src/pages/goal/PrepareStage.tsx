import { Check, ExternalLink } from 'lucide-react';
import { useEffect } from 'react';
import { inResume, livePlan, planDayLabel, practiceQuestFor, resumeBlankFilled, resumeBlankQuests, toggleResume, topWeaknesses, QUEST_CATEGORY_LABEL, RESUME_BLANK_HREF, DEFAULT_DAILY_MINUTES, type Goal, type Quest, type ResumeBlankQuest } from '@cc/core';
import { uid } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { CompleteQuest } from './CompleteQuest.tsx';
import { QuestPlanCard } from './QuestPlanCard.tsx';

// ③ 준비하기

export function PrepareStage({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const setQuest = (id: string, patch: Partial<Quest>) => j.setQuests((list) => list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const ROUND_ORDER = { 서류: 0, 인적성: 1, 면접: 2 } as const;
  const byRound = (a: Quest, b: Quest) => (a.tier === b.tier ? (ROUND_ORDER[a.round ?? '면접'] - ROUND_ORDER[b.round ?? '면접']) : a.tier === 'required' ? -1 : 1);
  const suggested = quests.filter((q) => q.status === 'suggested').sort(byRound);
  const active = quests.filter((q) => q.status === 'accepted');
  const done = quests.filter((q) => q.status === 'done');
  const weak = topWeaknesses(j.weakness, 2).filter((w) => !quests.some((q) => q.weaknessKey === w.key && q.status !== 'dropped'));
  // 공고 요건과 이어진 표준 이력서 빈칸. 담거나 넘기면 과제로 남겨서 다시 제안하지 않는다
  const blanks = resumeBlankQuests(goal, j.profile, quests);
  const takeBlank = (b: ResumeBlankQuest, status: 'accepted' | 'dropped') => j.setQuests((list) => [...list, { id: uid(), goalId: goal.id, ...b, status, createdAt: new Date().toISOString() }]);
  // 담아 둔 빈칸을 채우면 과제를 끝낸다 (나 탭이나 이력서 화면에서 채우고 돌아와도)
  const filled = active.filter((q) => q.resumeBlank && resumeBlankFilled(q.resumeBlank, goal, j.profile)).map((q) => q.id);
  useEffect(() => {
    if (filled.length) j.setQuests((list) => list.map((q) => (filled.includes(q.id) ? { ...q, status: 'done', doneAt: new Date().toISOString() } : q)));
  }, [filled.join(',')]);

  // 담은 과제를 오늘부터 다시 놓은 날짜 (진행 중 카드의 날짜 칩)
  const plan = livePlan(goal, quests, j.profile.prepMinutesPerDay ?? DEFAULT_DAILY_MINUTES);
  const when = new Map((plan?.slots ?? []).map((s) => [s.id, planDayLabel(s.start)]));

  const addPractice = (key: string) => {
    const w = j.weakness[key];
    const p = practiceQuestFor(w);
    j.setQuests((list) => [...list, { id: uid(), goalId: goal.id, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
  };

  if (!quests.length && !weak.length && !blanks.length)
    return <p className="muted">나와 비교하기를 하면 채울 과제를 골라 드려요.</p>;
  return (
    <>
      <QuestPlanCard goal={goal} quests={quests} />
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
      {blanks.length > 0 && (
        <>
          <h3>이력서에서 채울 칸</h3>
          <p className="small muted">공고에 적힌 것과 이어지는데 표준 이력서에서 비어 있어요.</p>
          <div className="quests">
            {blanks.map((b) => (
              <QuestCard key={b.resumeBlank} q={{ ...b, id: b.resumeBlank, goalId: goal.id, status: 'suggested', createdAt: '' }}>
                <div className="row">
                  <button className="btn btn--primary btn--sm" onClick={() => takeBlank(b, 'accepted')}>
                    담기
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => takeBlank(b, 'dropped')}>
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
              <QuestCard key={q.id} q={q} when={when.get(q.id)}>
                {q.resumeBlank ? (
                  <a className="btn btn--sm" href={RESUME_BLANK_HREF[q.resumeBlank].href}>
                    {RESUME_BLANK_HREF[q.resumeBlank].label}
                  </a>
                ) : (
                  <CompleteQuest goal={goal} q={q} onDone={(patch) => setQuest(q.id, patch)} />
                )}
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

export function QuestCard({ q, when, children }: { q: Quest; when?: string; children: React.ReactNode }) {
  return (
    <div className={`quest ${q.tier === 'required' ? 'quest--req' : ''}`}>
      <div className="quest-head">
        <span className={`badge ${q.tier === 'required' ? 'badge--req' : 'badge--rec'}`}>{q.tier === 'required' ? '필수' : '권장'}</span>
        {!q.resumeBlank && <span className="chip static">{QUEST_CATEGORY_LABEL[q.category]}</span>}
        {q.round && <span className="chip static">{q.round} 대비</span>}
        {when && <span className="chip static quest-when">{when}</span>}
        <strong>{q.title}</strong>
      </div>
      {q.trimmedFrom && <p className="small muted">남은 날에 맞춰 줄였어요. 원래는 "{q.trimmedFrom}"</p>}
      <p className="small">{q.why}</p>
      {/* 면접 연습 과제는 결과물을 받지 않고 모의면접으로 끝나서, AI가 적은 완료 기준 대신 앱의 기준을 보여 준다 */}
      {q.category === 'practice' ? (
        <p className="small done-when">끝내려면: 이 회사 모의면접에서 세 문항 이상 답하기</p>
      ) : (
        q.doneWhen && <p className="small done-when">끝내려면: {q.doneWhen}</p>
      )}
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
