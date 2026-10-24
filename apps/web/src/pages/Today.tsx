import { useEffect, useRef, useState } from 'react';
import { ChevronRight, ClipboardPen, Compass, Flag, MessagesSquare, Mic, NotebookPen, Repeat, Search, SquareCheckBig, Timer, UserRound } from 'lucide-react';
import { profileCompleteness, STAT_LABEL, todayTasks, type GrowthStats, type TodayTask } from '@cc/core';
import { useJourney, statDelta } from '../lib/journey.ts';
import { Character, DEFAULT_AVATAR, STAGE_NAMES } from '../components/Character.tsx';

const TASK_ICON: Record<TodayTask['kind'], typeof Mic> = {
  profile: UserRound,
  discovery: MessagesSquare,
  goal: Flag,
  research: Search,
  roadmap: Compass,
  quest: SquareCheckBig,
  interview: Mic,
  practice: Repeat,
  debrief: ClipboardPen,
  daily: Timer,
};

/** 햄스터가 오늘 할 일을 직접 권하는 말 */
function bubbleLine(t: TodayTask | undefined, name: string): string {
  const you = name ? `${name}님, ` : '';
  if (!t) return `${you}오늘은 짧게 연습만 해도 충분해요.`;
  switch (t.kind) {
    case 'profile':
      return `${you}우리 처음 만났네요! 먼저 어떤 분인지 알려 줄래요?`;
    case 'discovery':
      return `${you}면접에서 꺼낼 이야기, 같이 찾아볼까요?`;
    case 'goal':
      return `${you}어느 회사에 가고 싶어요? 같이 준비해요!`;
    case 'interview':
      return `${you}이제 소리 내서 연습해 볼 시간이에요!`;
    case 'practice':
      return `${you}어제 아쉬웠던 거, 오늘 한 번 더 해 봐요.`;
    case 'debrief':
      return `${you}면접 잘 다녀왔어요? 기억날 때 같이 정리해요!`;
    case 'daily':
      return `${you}오늘의 3분 면접, 딱 한 문제만 해 볼까요?`;
    default:
      return `${you}오늘은 "${t.title}" 해 볼까요?`;
  }
}

/** 숫자가 0에서부터 차오르는 연출 */
function useCountUp(value: number, ms = 700): number {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return shown;
}

function StatPill({ k, value, delta }: { k: keyof GrowthStats; value: number; delta?: number }) {
  const n = useCountUp(value);
  return (
    <div className={`pill pill-${k}`}>
      <span className="pill-label">{STAT_LABEL[k]}</span>
      <strong>{n}</strong>
      {delta ? <em className={delta > 0 ? 'up' : 'down'}>{delta > 0 ? `+${delta}` : delta}</em> : null}
    </div>
  );
}

const STAGE_AT = [0, 60, 140, 230, 320];

export function TodayPage() {
  const j = useJourney();
  const delta = statDelta(j.stats, j.yesterday);
  const comp = profileCompleteness(j.profile);
  const tasks = todayTasks({ goals: j.goals, cards: j.cards, quests: j.quests, sessions: j.sessions, weakness: j.weakness });
  if (comp.percent === 0) tasks.unshift({ kind: 'profile', title: '나에 대해 알려주기', detail: '객관식으로 3분이면 돼요. 이력서가 없어도 괜찮아요.', href: '#/me/profile' });
  const [main, ...rest] = tasks;
  const grew = Object.values(delta).some((d) => (d ?? 0) > 0);

  const lo = STAGE_AT[j.level.stage];
  const hi = STAGE_AT[j.level.stage + 1] ?? lo + 100;
  const progress = Math.min(100, Math.round(((j.level.total - lo) / (hi - lo)) * 100));
  const [bar, setBar] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setBar(progress), 150);
    return () => window.clearTimeout(t);
  }, [progress]);

  return (
    <div className="today">
      <section className="stage-scene" aria-label="내 햄스터">
        <div className="scene-sky" aria-hidden>
          <span className="cloud c1" />
          <span className="cloud c2" />
        </div>
        <div className="scene-top">
          <span className="lv-badge">Lv.{j.level.level}</span>
          <span className="stage-name">{j.level.stageName}</span>
          <a className="dress-btn" href="#/me/avatar">
            햄스터 바꾸기
          </a>
        </div>

        <div className="bubble-say" key={main?.title ?? 'none'}>
          <p>{bubbleLine(main, j.profile.name)}</p>
          {main ? (
            <a className="btn btn--primary btn--sm" href={main.href}>
              {main.title} <ChevronRight size={16} />
            </a>
          ) : (
            <a className="btn btn--primary btn--sm" href="#/practice">
              연습하러 가기 <ChevronRight size={16} />
            </a>
          )}
        </div>

        <div className="scene-hamster">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={320} happy={grew} />
        </div>
        <div className="scene-floor" aria-hidden />

        <div className="xp">
          <div className="xp-bar">
            <div className="xp-fill" style={{ width: `${bar}%` }} />
          </div>
          <span className="small">{j.level.toNext > 0 ? `${STAGE_NAMES[j.level.stage + 1]}까지 ${j.level.toNext}점` : '가장 멋진 모습이에요!'}</span>
        </div>
      </section>

      <div className="page today-body">
        <div className="pills">
          {(Object.keys(STAT_LABEL) as (keyof GrowthStats)[]).map((k) => (
            <StatPill key={k} k={k} value={j.stats[k]} delta={delta[k]} />
          ))}
        </div>
        {grew && <p className="grew-line">어제보다 자랐어요. 이 기세로 하나만 더 해 봐요!</p>}

        {rest.length > 0 && (
          <section>
            <h2>이것도 해 볼 수 있어요</h2>
            <div className="tasks">
              {rest.slice(0, 2).map((t) => {
                const Icon = TASK_ICON[t.kind] ?? NotebookPen;
                return (
                  <a key={`${t.kind}-${t.title}`} href={t.href} className="task">
                    <span className={`task-icon ti-${t.kind}`}>
                      <Icon size={24} strokeWidth={2.2} />
                    </span>
                    <span className="task-body">
                      <strong>{t.title}</strong>
                      <span className="muted small">{t.detail}</span>
                    </span>
                    <span className="task-go" aria-hidden>
                      <ChevronRight size={22} />
                    </span>
                  </a>
                );
              })}
            </div>
          </section>
        )}

        {j.goals.length > 0 && (
          <section>
            <div className="section-head">
              <h2>내 목표</h2>
              <a href="#/goals" className="small">
                모두 보기
              </a>
            </div>
            <div className="goal-strip">
              {j.goals.slice(0, 3).map((g) => {
                const done = j.quests.filter((q) => q.goalId === g.id && q.status === 'done').length;
                const total = j.quests.filter((q) => q.goalId === g.id && q.status !== 'dropped' && q.status !== 'suggested').length;
                return (
                  <a key={g.id} href={`#/goal/${g.id}`} className="card card--link goal-mini">
                    <strong>{g.company}</strong>
                    <span className="muted small">{g.role}</span>
                    <span className="small">{total ? `준비 과제 ${done}/${total}` : '여정 시작 전'}</span>
                  </a>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
