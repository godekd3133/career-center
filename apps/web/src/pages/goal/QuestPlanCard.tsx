import { useState } from 'react';
import {
  applyPlan,
  daysUntil,
  livePlan,
  minutesLabel,
  planDayLabel,
  planEnd,
  planQuests,
  planStrategy,
  practiceQuestFor,
  questPlanItem,
  replanNote,
  resumeBlankQuests,
  topWeaknesses,
  DAILY_MINUTE_CHOICES,
  DEFAULT_DAILY_MINUTES,
  type Goal,
  type PlanItem,
  type Quest,
} from '@cc/core';
import { uid } from '../../lib/store.ts';
import { useJourney } from '../../lib/journey.ts';
import './questPlan.css';

/**
 * ③ 준비하기의 "이렇게 짜 봤어요": 남은 날과 하루 쓸 시간으로 과제를 날짜에 놓아 보여 주고,
 * "모두 담기"를 눌러야 담는다. 담은 뒤에는 오늘부터 다시 놓은 모습이 진행 중 과제의 날짜 칩으로 보인다
 */
export function QuestPlanCard({ goal, quests }: { goal: Goal; quests: Quest[] }) {
  const j = useJourney();
  const [skip, setSkip] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [pickTime, setPickTime] = useState(false);
  const asked = j.profile.prepMinutesPerDay != null;
  const daily = j.profile.prepMinutesPerDay ?? DEFAULT_DAILY_MINUTES;

  // 계획 재료: 제안된 과제와 담은 과제, 아직 과제가 아닌 이력서 빈칸과 약점 연습
  const blanks = resumeBlankQuests(goal, j.profile, quests);
  const weak = topWeaknesses(j.weakness, 2).filter((w) => !quests.some((q) => q.weaknessKey === w.key && q.status !== 'dropped'));
  const items: PlanItem[] = [
    ...quests.filter((q) => q.status === 'suggested' || q.status === 'accepted').map(questPlanItem),
    ...blanks.map((b) => ({ id: `blank:${b.resumeBlank}`, title: b.title, effort: b.effort, tier: b.tier, round: b.round, target: b.target, sourceQuote: b.sourceQuote })),
    ...weak.map((w) => {
      const p = practiceQuestFor(w);
      return { id: `weak:${w.key}`, title: p.title, effort: p.effort, tier: 'recommended' as const, round: '면접' as const, target: p.target, weaknessKey: w.key };
    }),
  ];
  const live = livePlan(goal, quests, daily);
  // 마감일이 없는 공고는 과제 시간으로 지원 목표일을 잡는다. 담은 계획이 있으면 그 날짜를 따른다
  const end = live?.end ?? planEnd(goal, new Date(), { items, dailyMinutes: daily, skip });
  const note = live ? replanNote(live, quests) : null;
  const proposing = !live || open || !!note?.needsOk;

  if (!end) {
    return items.some((x) => !x.accepted) ? <p className="plan-hint small muted">면접일이나 서류 마감일을 넣으면 남은 날에 맞춰 과제를 짜 드려요.</p> : null;
  }
  if (!proposing) {
    return (
      <div className="plan-bar">
        <span className="small">{note?.text ?? `${end.label}까지 하루 ${minutesLabel(daily)}씩 짠 계획대로 가고 있어요.`}</span>
        <button className="link-btn small" onClick={() => setOpen(true)}>
          다시 짜기
        </button>
      </div>
    );
  }
  // 다시 짜면 담은 과제도 지금 놓인 날 대신 오늘부터 새로 놓는다
  // 빠듯해서 다시 짤 때는 담은 과제만 다시 놓는다 (새 제안은 아래 목록에서 따로 고른다)
  const pool = open ? items.map((x) => ({ ...x, plannedFor: undefined, plannedUntil: undefined })) : live ? items.filter((x) => x.accepted) : items;
  const plan = planQuests({ goal, items: pool, dailyMinutes: daily, skip });
  if (!plan || !items.length) return null;
  const strategy = planStrategy(plan, pool, goal.roadmap?.gaps ?? [], j.cards, j.weakness);
  // 다시 짜면 지원 목표일도 새로 잡히니 아래는 짠 계획의 끝나는 날을 쓴다
  const shown = plan.end;
  const left = daysUntil(shown.date);
  const [, mm, dd] = shown.date.split('-').map(Number);
  const eve = shown.label === '면접' ? '리허설' : '제출 마무리';

  const setDaily = (m: number) => {
    j.setProfile((p) => ({ ...p, prepMinutesPerDay: m, updatedAt: new Date().toISOString() }));
    setPickTime(false);
  };
  const takeAll = () => {
    // 이력서 빈칸과 약점 연습은 여기서 과제로 만들어 담는다
    const created: Quest[] = [];
    const ids = new Map<string, string>();
    const now = new Date().toISOString();
    for (const s of plan.slots) {
      const blank = s.id.startsWith('blank:') ? blanks.find((b) => `blank:${b.resumeBlank}` === s.id) : undefined;
      const w = s.id.startsWith('weak:') ? j.weakness[s.id.slice(5)] : undefined;
      const base = blank ? { ...blank } : w ? { ...practiceQuestFor(w), tier: 'recommended' as const, sourceQuote: null, links: [], weaknessKey: w.key } : null;
      if (!base) continue;
      const q: Quest = { id: uid(), goalId: goal.id, ...base, status: 'accepted', createdAt: now };
      created.push(q);
      ids.set(s.id, q.id);
    }
    j.setQuests((list) => applyPlan([...list, ...created], { ...plan, slots: plan.slots.map((s) => ({ ...s, id: ids.get(s.id) ?? s.id })) }));
    if (!asked) setDaily(daily);
    setSkip([]);
    setOpen(false);
  };

  return (
    <section className="plan">
      <h3>{note?.needsOk && !open ? '남은 날에 맞춰 다시 짜 봤어요' : '이렇게 짜 봤어요'}</h3>
      <p className="small muted">
        {shown.label}까지 {left}일, 하루 {minutesLabel(daily)}이면 {minutesLabel(plan.days * daily)} 쓸 수 있어요. 전날은 {eve}로 비워 뒀어요.
      </p>
      {shown.ideal && <p className="small muted">마감일이 없는 공고라 과제에 드는 시간으로 지원 목표일을 {mm}월 {dd}일로 잡았어요.</p>}
      {note?.needsOk && !open && <p className="small">{note.text}</p>}
      {strategy && <p className="plan-strategy">{strategy}</p>}
      {(!asked || pickTime) && (
        <div className="plan-time">
          <span className="small">하루에 준비에 얼마나 쓸 수 있어요?</span>
          <div className="chips">
            {DAILY_MINUTE_CHOICES.map((m) => (
              <button key={m} className={`chip ${m === daily ? 'selected' : ''}`} onClick={() => setDaily(m)}>
                {minutesLabel(m)}
              </button>
            ))}
          </div>
        </div>
      )}
      {plan.days === 0 ? (
        <p className="small">{shown.label}이 코앞이라 과제 대신 {eve}에 집중해요.</p>
      ) : (
        <ol className="plan-days">
          {plan.slots.map((s) => (
            <li key={s.id}>
              <span className="plan-when">{planDayLabel(s.start)}</span>
              <div className="plan-what">
                <strong>{s.title}</strong>
                {s.end !== s.start && <span className="small muted">{planDayLabel(s.end)}까지 나눠서</span>}
                {s.trimmed && <span className="small muted">원래 {s.trimmed.from}개였는데 남은 날에 맞춰 줄였어요.</span>}
              </div>
              <span className="plan-min small muted">{minutesLabel(s.minutes)}</span>
              <button className="btn btn--ghost btn--sm" onClick={() => setSkip((x) => [...x, s.id])}>
                빼기
              </button>
            </li>
          ))}
          {plan.later.map((x) => (
            <li key={x.id} className="plan-later">
              <span className="plan-when">시간 나면</span>
              <div className="plan-what">
                <strong>{x.title}</strong>
                <span className="small muted">{x.reason === 'long' ? `${x.effort}쯤 걸려서 ${shown.label} 전엔 빠듯해요.` : '뺀 과제예요.'}</span>
              </div>
              <span />
              {x.reason === 'skipped' ? (
                <button className="btn btn--ghost btn--sm" onClick={() => setSkip((list) => list.filter((id) => id !== x.id))}>
                  넣기
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="row">
        {plan.slots.length > 0 && (
          <button className="btn btn--primary" onClick={takeAll}>
            {live && !open ? '이대로 바꾸기' : '모두 담기'}
          </button>
        )}
        {asked && !pickTime && (
          <button className="btn btn--ghost btn--sm" onClick={() => setPickTime(true)}>
            하루 {minutesLabel(daily)} 바꾸기
          </button>
        )}
        {open && (
          <button className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>
            그대로 두기
          </button>
        )}
      </div>
    </section>
  );
}
