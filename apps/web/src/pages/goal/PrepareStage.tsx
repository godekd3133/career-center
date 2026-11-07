import { Check, ExternalLink } from 'lucide-react';
import { inResume, practiceQuestFor, toggleResume, topWeaknesses, QUEST_CATEGORY_LABEL, type Goal, type Quest } from '@cc/core';
import { uid } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { CompleteQuest } from './CompleteQuest.tsx';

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

  const addPractice = (key: string) => {
    const w = j.weakness[key];
    const p = practiceQuestFor(w);
    j.setQuests((list) => [...list, { id: uid(), goalId: goal.id, ...p, tier: 'recommended', sourceQuote: null, links: [], status: 'accepted', createdAt: new Date().toISOString(), weaknessKey: key }]);
  };

  if (!quests.length && !weak.length)
    return <p className="muted">나와 비교하기를 하면 채울 과제를 골라 드려요.</p>;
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

export function QuestCard({ q, children }: { q: Quest; children: React.ReactNode }) {
  return (
    <div className={`quest ${q.tier === 'required' ? 'quest--req' : ''}`}>
      <div className="quest-head">
        <span className={`badge ${q.tier === 'required' ? 'badge--req' : 'badge--rec'}`}>{q.tier === 'required' ? '필수' : '권장'}</span>
        <span className="chip static">{QUEST_CATEGORY_LABEL[q.category]}</span>
        {q.round && <span className="chip static">{q.round} 대비</span>}
        <strong>{q.title}</strong>
      </div>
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
