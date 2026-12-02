import { useEffect, useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { inResume, livePlan, planDayLabel, practiceQuestFor, resumeBlankFilled, resumeBlankQuests, toggleResume, topWeaknesses, QUEST_CATEGORY_LABEL, RESUME_BLANK_HREF, DEFAULT_DAILY_MINUTES, type Goal, type Quest, type ResumeBlankQuest } from '@cc/core';
import { uid } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import { CompleteQuest } from './CompleteQuest.tsx';
import { QuestPlanCard } from './QuestPlanCard.tsx';
import { PrepStanding } from '../../components/PeerShare.tsx';
import { safeHref } from '../../lib/safeHref.ts';
import { InfoSheet } from '../../components/unfold/InfoSheet.tsx';

// ③ 준비하기

type PrepGroup = 'active' | 'pick' | 'done';
const PREP_GROUPS: { key: PrepGroup; label: string }[] = [
  { key: 'active', label: '하는 중' },
  { key: 'pick', label: '고를 것' },
  { key: 'done', label: '끝낸 것' },
];

/** 제안 과제는 처음에 이만큼만 보여 주고 나머지는 접어 둔다 */
const SUGGEST_SHOWN = 2;

export function PrepareStage({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const [moreOpen, setMoreOpen] = useState(false);
  const [group, setGroup] = useState<PrepGroup | null>(null);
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
  // 서류가 공고 요건을 채운 채점표와 준비한 양 (순위는 나누기를 켰고 같은 공고 20명 넘을 때만)
  const standing = <PrepStanding goal={goal} quests={quests} />;
  const shownSuggested = moreOpen ? suggested : suggested.slice(0, SUGGEST_SHOWN);
  const cardTitle = (id?: string) => (id ? j.profile.experiences.find((e) => e.id === id)?.title : undefined);
  // 하는 중, 고를 과제, 끝낸 과제를 한 번에 한 묶음씩 본다. 처음에는 할 일이 있는 묶음부터
  const sizes: Record<PrepGroup, number> = { active: active.length, pick: suggested.length + blanks.length + weak.length, done: done.length };
  const groups = PREP_GROUPS.filter((g) => sizes[g.key] > 0 || g.key === 'active');
  const shownGroup: PrepGroup = group && groups.some((g) => g.key === group) ? group : (groups.find((g) => sizes[g.key] > 0)?.key ?? 'active');
  return (
    <>
      {(done.length > 0 || active.length > 0) && (
        <div className="prep-summary">
          <span className="quest-dots" aria-hidden>
            {done.map((q) => <i key={q.id} className="done" />)}
            {active.map((q) => <i key={q.id} className="active" />)}
          </span>
          <strong>{[done.length > 0 && `${done.length}개 끝냈어요`, active.length > 0 && `${active.length}개 하는 중이에요`].filter(Boolean).join(', ')}</strong>
        </div>
      )}
      {groups.length > 1 && (
        <div className="seg seg--wide prep-tabs" role="tablist" aria-label="과제 묶음">
          {groups.map((g) => (
            <button key={g.key} role="tab" aria-selected={shownGroup === g.key} className={shownGroup === g.key ? 'on' : ''} onClick={() => setGroup(g.key)}>
              {g.label}
              <span className="prep-tab-n" key={sizes[g.key]}>{sizes[g.key]}</span>
            </button>
          ))}
        </div>
      )}
      <div className="prep-group" key={shownGroup}>
      {shownGroup === 'active' && active.length === 0 && <p className="muted small prep-empty">아직 담은 과제가 없어요. 고를 과제에서 해 볼 것을 담아 주세요.</p>}
      {shownGroup === 'active' && active.length > 0 && (
        <>
          {groups.length < 2 && <h3>하는 중</h3>}
          <div className="quests">
            {active.map((q) => (
              <QuestCard key={q.id} q={q} when={when.get(q.id)} open>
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
      {shownGroup === 'active' && <QuestPlanCard goal={goal} quests={quests} />}
      {shownGroup === 'pick' && suggested.length > 0 && (
        <>
          <h3>제안하는 과제</h3>
          <p className="muted small">해 볼 과제를 담아 주세요. 필수는 공고에 적힌 요건이에요.</p>
          <div className="quests">
            {shownSuggested.map((q) => (
              <QuestCard key={q.id} q={q}>
                <div className="quest-actions">
                  <button className="btn btn--sm" onClick={() => setQuest(q.id, { status: 'accepted' })}>
                    담기
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => setQuest(q.id, { status: 'dropped' })}>
                    이번엔 넘기기
                  </button>
                </div>
              </QuestCard>
            ))}
          </div>
          {suggested.length > SUGGEST_SHOWN && (
            <button className="btn btn--ghost btn--sm quest-more-btn" onClick={() => setMoreOpen(!moreOpen)}>
              {moreOpen ? '접기' : `제안 ${suggested.length - SUGGEST_SHOWN}개 더 보기`}
            </button>
          )}
        </>
      )}
      {shownGroup === 'pick' && blanks.length > 0 && (
        <>
          <h3>이력서에서 채울 칸</h3>
          <p className="small muted">공고에 적힌 것과 이어지는데 표준 이력서에서 비어 있어요.</p>
          <div className="quests">
            {blanks.map((b) => (
              <QuestCard key={b.resumeBlank} q={{ ...b, id: b.resumeBlank, goalId: goal.id, status: 'suggested', createdAt: '' }}>
                <div className="quest-actions">
                  <button className="btn btn--sm" onClick={() => takeBlank(b, 'accepted')}>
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
      {shownGroup === 'pick' && weak.length > 0 && (
        <>
          <h3>연습하면 좋아질 것</h3>
          <div className="quests">
            {weak.map((w) => {
              const p = practiceQuestFor(w);
              return (
                <div key={w.key} className="quest">
                  <span className="quest-meta">{QUEST_CATEGORY_LABEL[p.category]}</span>
                  <strong className="quest-title">{p.title}</strong>
                  <p className="small">{p.why}</p>
                  <div className="quest-actions">
                    <button className="btn btn--sm" onClick={() => addPractice(w.key)}>
                      담기
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {shownGroup === 'done' && done.length > 0 && (
        <>
          {groups.length < 2 && <h3>끝낸 과제</h3>}
          <ul className="quest-done">
            {done.map((q) => (
              <li key={q.id}>
                <Check size={18} strokeWidth={3} className="inline-ok" />
                <div className="grow">
                  <strong>{q.title}</strong>
                  {q.submission && <div className="small muted">{submissionLabel(q, cardTitle(q.cardId))}</div>}
                  {(q.submission?.kind === 'cert' || q.cardId) && (
                    <div className="quest-done-actions">
                      {q.submission?.kind === 'cert' && <ResumeToggle kind="cert" sourceId={q.submission.name} />}
                      {q.cardId && <ResumeToggle kind="experience" sourceId={q.cardId} />}
                      {q.cardId && (
                        <a href="#/me/cards" className="small">
                          경험 카드 보기
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      </div>
      {/* 서류가 공고 요건을 채운 정도는 과제 묶음 아래에 */}
      {standing}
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

function submissionLabel(q: Quest, cardTitle?: string): string {
  const s = q.submission!;
  switch (s.kind) {
    case 'cert':
      return `내가 제출한 자격증: ${s.name}${s.date ? ` (${s.date})` : ''}`;
    case 'portfolio':
      return cardTitle ? `결과물을 경험 카드 "${cardTitle}"로 남겼어요` : `내가 제출한 결과물: ${s.url}`;
    case 'experience':
      return cardTitle ? `경험 카드 "${cardTitle}"로 남겼어요` : '내가 적은 경험으로 카드를 만들었어요';
    case 'study':
      return '배운 것을 정리했어요';
    case 'practice':
      return '모의면접으로 연습했어요';
  }
}

export function QuestCard({ q, open = false, when, children }: { q: Quest; open?: boolean; when?: string; children: React.ReactNode }) {
  // 면접 연습 과제는 결과물을 받지 않고 모의면접으로 끝나서, AI가 적은 완료 기준 대신 앱의 기준을 보여 준다
  const doneWhen = q.category === 'practice' ? '이 회사 모의면접에서 세 문항 이상 답하기' : q.doneWhen;
  const detail = (
    <>
      {doneWhen && <p className="small done-when">끝내려면: {doneWhen}</p>}
      {q.links.length > 0 && (
        <div className="small">
          {q.links.map((l) =>
            safeHref(l.url) ? (
              <a key={l.url} href={safeHref(l.url)!} target="_blank" rel="noreferrer" className="quest-link">
                {l.title} <ExternalLink size={13} />
              </a>
            ) : (
              <span key={l.url} className="quest-link">
                {l.title}
              </span>
            ),
          )}
        </div>
      )}
    </>
  );
  const hasDetail = !!doneWhen || q.links.length > 0;
  // 끝내는 방법은 카드 안에 펼치지 않고 아래에서 올라오는 창으로 본다
  const [sheet, setSheet] = useState(false);
  return (
    <div className={`quest ${q.tier === 'required' ? 'quest--req' : ''}`}>
      <div className="quest-meta">
        {when && <span className="quest-when">{when}</span>}
        {q.tier === 'required' && <span className="badge badge--req">필수</span>}
        {!q.resumeBlank && <span>{QUEST_CATEGORY_LABEL[q.category]}</span>}
        {q.from === 'fit' && <span>회사 맞추기에서 담음</span>}
        {q.round && <span>{q.round} 대비</span>}
        {q.effort && <span>예상 {q.effort}</span>}
      </div>
      <strong className="quest-title">{q.title}</strong>
      {q.trimmedFrom && <p className="small muted">남은 날에 맞춰 줄였어요. 원래는 "{q.trimmedFrom}"</p>}
      <p className="small">{q.why}</p>
      {hasDetail &&
        (open ? (
          detail
        ) : (
          <>
            <button type="button" className="link-btn small quest-detail-open" onClick={() => setSheet(true)}>
              끝내는 방법 보기
            </button>
            {sheet && (
              <InfoSheet title={q.title} sub="이렇게 하면 이 과제를 끝낸 거예요" onClose={() => setSheet(false)}>
                {detail}
              </InfoSheet>
            )}
          </>
        ))}
      {children}
    </div>
  );
}
