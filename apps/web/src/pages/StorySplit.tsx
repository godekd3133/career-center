import { useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, FileText, MessageCircle, Mic, NotebookPen, Plus, Search } from 'lucide-react';
import { activeGoals, angleLine, withJosa, cardUsage, leadLine, linkReason, storySplit, type CardUsage } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { setReturnGoal } from '../lib/store.ts';
import { go } from '../lib/router.ts';
import { toast } from '../lib/celebrate.ts';
import { Coach } from '../components/Character.tsx';
import { CompanyMark } from '../components/Jobs.tsx';
import { SlideDeck } from '../components/unfold/SlideDeck.tsx';
import '../menuList.css';
import '../storySplit.css';

/**
 * 회사마다 앞세울 경험 (#/goals/split). 목표가 둘 이상일 때 목표 목록과 경험 카드 목록에서 들어온다.
 * 배분은 core storySplit.ts의 규칙으로만 한다. AI는 쓰지 않는다.
 */

/** 카드 하나가 쓰인 곳을 짧은 표시들로 */
function UsageTags({ usage }: { usage: CardUsage }) {
  const tags: { key: string; icon: typeof FileText; text: string }[] = [];
  if (usage.resume) tags.push({ key: 'resume', icon: FileText, text: '이력서' });
  for (const l of usage.letters) tags.push({ key: `l-${l.goalId}`, icon: NotebookPen, text: `${l.company} 자소서` });
  if (usage.answers) tags.push({ key: 'answers', icon: Mic, text: `모의면접 답 ${usage.answers}번` });
  if (usage.debriefs) tags.push({ key: 'debriefs', icon: MessageCircle, text: `복기 ${usage.debriefs}번` });
  if (!tags.length) return <span className="ss-used-none small">아직 서류와 연습에 쓰지 않았어요</span>;
  return (
    <span className="ss-tags">
      {tags.map(({ key, icon: Icon, text }) => (
        <span key={key} className="ss-tag">
          <Icon size={13} aria-hidden /> {text}
        </span>
      ))}
    </span>
  );
}

const MORE = [
  ['shared', '같이 쓰는 경험'],
  ['blanks', '빈 요건'],
  ['usage', '쓰인 곳'],
] as const;
type More = (typeof MORE)[number][0];

export function StorySplitPage() {
  const j = useJourney();
  const [pickedMore, setMore] = useState<More | null>(null);
  const live = activeGoals(j.goals);
  const split = useMemo(() => storySplit(j.goals, j.cards, j.quests), [j.goals, j.cards, j.quests]);
  const usage = useMemo(() => new Map(j.cards.map((c) => [c.id, cardUsage(c, { profile: j.profile, goals: j.goals, sessions: j.sessions })])), [j.cards, j.profile, j.goals, j.sessions]);
  const findFor = (goalId: string) => {
    setReturnGoal(goalId);
    go('me/discover');
  };
  const takeQuest = (questId: string, company: string) => {
    j.setQuests((list) => list.map((q) => (q.id === questId ? { ...q, status: 'accepted' as const } : q)));
    toast('과제로 담았어요', `${company} 준비하기에서 이어서 해요`);
  };

  const back = (
    <a href="#/goals" className="back small">
      <ArrowLeft size={16} /> 목표
    </a>
  );
  if (live.length < 2)
    return (
      <div className="page narrow">
        {back}
        <div className="empty card">
          <Coach pose="think" size={110} />
          <h2>목표가 둘 이상이면 회사마다 앞세울 경험을 나눠 드려요</h2>
          <a className="btn btn--primary" href="#/goal/new">
            목표 하나 더 정하기
          </a>
        </div>
      </div>
    );
  if (!j.cards.length)
    return (
      <div className="page narrow">
        {back}
        <div className="empty card">
          <Coach pose="think" size={110} />
          <h2>경험 카드가 있으면 회사마다 나눠 드릴게요</h2>
          <a className="btn btn--primary" href="#/me/discover">
            대화로 경험 찾기
          </a>
        </div>
      </div>
    );

  const firstLead = split.leads.find((l) => l.card);
  const uncompared = split.leads.filter((l) => !l.compared);
  // 아래 묶음 탭: 내용이 있는 것만, 고른 게 없으면 첫 탭
  const moreTabs = MORE.filter(([k]) => (k === 'shared' ? split.shared.length > 0 : k === 'blanks' ? split.blanks.length > 0 || uncompared.length > 0 : true));
  const more: More = pickedMore && moreTabs.some(([k]) => k === pickedMore) ? pickedMore : moreTabs[0][0];

  return (
    <div className="page narrow story-split">
      {back}
      <div className="ss-hero">
        <div>
          <h1>회사마다 앞세울 경험</h1>
          <p className="lead">
            경험 카드 {j.cards.length}장을 목표 {live.length}곳의 공고와 맞춰 봤어요.
          </p>
        </div>
        <Coach pose="note" size={96} />
      </div>

      <section className="ss-section">
        <h2>회사별로 이렇게 가요</h2>
        {/* 회사마다 한 장. 위 칩에서 회사를 고르거나 옆으로 넘겨 본다 */}
        <SlideDeck
          label="회사별 앞세울 경험"
          chips
          className="ss-deck"
          slides={split.leads.map((l) => ({
            key: l.goalId,
            label: l.company,
            body: (
              <div className="card ss-lead">
          <div className="ss-lead-head">
            <CompanyMark company={l.company} size={40} url={live.find((g) => g.id === l.goalId)?.posting?.url} />
            <div className="grow">
              <a className="ss-company" href={`#/goal/${l.goalId}`}>
                {l.company}
              </a>
              <div className="muted small">{l.role}</div>
            </div>
          </div>
          {l.card && l.link ? (
            <>
              <p className="ss-lead-line">{leadLine(l.company, l.card.title)}</p>
              <p className="ss-reason small">{linkReason(l.link)}</p>
              {l.link.meaning && l.link.source !== 'trait' && <p className="ss-meaning small muted">{l.link.meaning}</p>}
              {l.others.length > 0 && (
                <p className="small muted ss-others">이 회사에는 {l.others.map((o) => `"${o.title}"`).join(', ')}도 이어져요</p>
              )}
              <div className="ss-actions">
                <a className="btn btn--sm" href={`#/goal/${l.goalId}/practice`}>
                  <Mic size={15} /> 이 경험으로 질문 연습하기
                </a>
                <a className="btn btn--sm btn--ghost" href={`#/goal/${l.goalId}/form`}>
                  <NotebookPen size={15} /> 자소서에 넣기
                </a>
              </div>
            </>
          ) : (
            <div className="ss-none">
              <p className="small">이 회사 공고와 이어지는 경험 카드가 아직 없어요.</p>
              <button className="btn btn--sm" onClick={() => findFor(l.goalId)}>
                <Search size={15} /> 이 회사에 맞는 경험 찾기
              </button>
            </div>
          )}
              </div>
            ),
          }))}
        />
      </section>

      {/* 나머지 셋은 한 번에 하나씩: 여러 회사에 쓰는 경험, 비어 있는 요건, 경험이 쓰인 곳 */}
      <section className="ss-section">
        <div className="seg seg--wide ss-more-tabs" role="tablist" aria-label="더 보기">
          {moreTabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={more === k} className={more === k ? 'on' : ''} onClick={() => setMore(k)}>
              {label}
            </button>
          ))}
        </div>
      </section>
      {more === 'shared' && split.shared.length > 0 && (
        <section className="ss-section ss-tab-body">
          <p className="muted small">같은 경험도 회사마다 꺼낼 쪽을 달리해요.</p>
          {split.shared.map((s) => (
            <div key={s.cardId} className="card ss-shared">
              <strong className="ss-card-title">{s.title}</strong>
              <ul className="ss-angles">
                {s.angles.map((a) => (
                  <li key={a.goalId}>
                    <span className="ss-angle-co">{a.company}</span>
                    <span className="ss-angle-text">{angleLine(a.link)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {more === 'blanks' && (split.blanks.length > 0 || uncompared.length > 0) && (
        <section className="ss-section ss-tab-body">
          {split.blanks.length > 0 && <p className="muted small">과제로 담아 두면 해낸 결과가 경험 카드로 남아요.</p>}
          <ul className="ss-blanks">
            {split.blanks.map((b) => (
              <li key={`${b.goalId}-${b.target}`} className="card ss-blank">
                <div className="ss-blank-head">
                  <span className="ss-angle-co">{b.company}</span>
                  {b.required && <span className="badge badge--req">필수</span>}
                </div>
                <strong>{b.meaning || b.target}</strong>
                {b.quote && <div className="quote small">“{b.quote}”</div>}
                <div className="ss-actions">
                  {b.quest?.status === 'suggested' ? (
                    <button className="btn btn--sm" onClick={() => takeQuest(b.quest!.id, b.company)}>
                      <Plus size={15} /> 과제로 담기
                    </button>
                  ) : b.quest ? (
                    <a className="btn btn--sm btn--ghost" href={`#/goal/${b.goalId}/prepare`}>
                      담은 과제 보기
                    </a>
                  ) : (
                    <a className="btn btn--sm btn--ghost" href={`#/goal/${b.goalId}/prepare`}>
                      준비하기에서 과제 고르기
                    </a>
                  )}
                  {b.quest && <span className="small muted ss-quest-title">{b.quest.title}</span>}
                </div>
              </li>
            ))}
          </ul>
          {uncompared.map((l) => (
            <p key={l.goalId} className="small muted ss-uncompared">
              {withJosa(l.company, '은', '는')} 나와 비교하기를 하면 빈 요건까지 보여요. <a href={`#/goal/${l.goalId}/compare`}>나와 비교하기</a>
            </p>
          ))}
        </section>
      )}

      {more === 'usage' && (
      <section className="ss-section ss-tab-body">
        {/* 카드마다 한 줄. 카드를 여러 장 쌓지 않고 한 장 안에 줄로 */}
        <ul className="ss-usage menu-list">
          {j.cards.map((c) => {
            const u = usage.get(c.id)!;
            const idle = split.unused.some((x) => x.id === c.id);
            return (
              <li key={c.id} className={`ss-usage-row ${idle ? 'is-idle' : ''}`}>
                <div className="ss-usage-head">
                  <BookOpen size={16} aria-hidden />
                  <strong className="ss-card-title">{c.title}</strong>
                </div>
                <UsageTags usage={u} />
                {idle && <span className="small ss-idle">아직 어느 회사 공고와도 이어지지 않았어요</span>}
              </li>
            );
          })}
        </ul>
      </section>
      )}

      {firstLead && (
        <a className="btn btn--primary btn--lg ss-main" href={`#/goal/${firstLead.goalId}/practice`}>
          {firstLead.company} 질문 연습 시작하기
        </a>
      )}
    </div>
  );
}
