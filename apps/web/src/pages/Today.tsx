import { confetti } from '../lib/celebrate.ts';
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, ChevronRight, ClipboardPen, FileCheck, Compass, Flag, MessagesSquare, Mic, NotebookPen, Repeat, RotateCcw, Search, SquareCheckBig, Timer, UserRound } from 'lucide-react';
import { hasInterest, jobInterest, STAT_LABEL, weekPractice, type GrowthStats, type TodayTask } from '@cc/core';
import { JobRow, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { useRecommended } from '../lib/jobs.ts';
import { go } from '../lib/router.ts';
import { useJourney, statDelta, goalStatusLine } from '../lib/journey.ts';
import { MyPrep } from '../components/MyPrep.tsx';
import { bgSrc, Character, DEFAULT_AVATAR, itemSrc } from '../components/Character.tsx';
import { Gift } from 'lucide-react';
import { Dialog } from '../components/Dialog.tsx';
import { DemoNote } from '../components/DemoNote.tsx';
import { EveNotice } from '../components/Energy.tsx';
import { useCelebrationFree } from '../components/Overlays.tsx';
import type { WardrobeItem } from '@cc/core';
import { useGoalFromJob } from '../lib/goalFromJob.ts';
import { usePrefetchList } from '../lib/companyPrefetch.ts';
import { XpGauge } from '../components/XpGauge.tsx';
import { SceneFx } from '../components/SceneFx.tsx';
import { SeedIcon } from '../components/Shop.tsx';
import { WhileWaiting } from '../components/WhileWaiting.tsx';
import { TodayDocCard } from '../components/DocWait.tsx';
import { useFirstWeek } from '../lib/firstWeek.ts';
import { pickToday, type FocusTask } from '../lib/todayFocus.ts';
import { GrowthCard } from '../components/GrowthCard.tsx';
import { RecallChip } from '../components/RecallChip.tsx';
import { MockHero } from '../components/MockHero.tsx';
import '../rehearsal.css';
import '../todayFocus.css';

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
  dday: CalendarClock,
  deadline: FileCheck,
  retry: RotateCcw,
};

/** 햄스터 말풍선: 할 일은 맨 위 카드가 말하니, 여기서는 짧게 곁들이는 말만 */
function hamsterLine(t: TodayTask | null, name: string, quiet: boolean): string {
  const you = name ? `${name}님, ` : '';
  if (quiet) return `${you}오늘은 받은 질문만 적어 두면 돼요.`;
  if (!t) return `${you}오늘 할 일은 다 했어요. 짧게 연습만 해도 충분해요.`;
  if (t.kind === 'dday' || t.kind === 'deadline') return `${you}날짜가 다가와요. 위에 있는 것 하나만 하면 돼요.`;
  if (t.kind === 'retry') return `${you}같은 질문에 다시 답하면 얼마나 나아졌는지 바로 보여요.`;
  return `${you}오늘은 위에 있는 것 하나면 충분해요.`;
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

/** 할 일 옆에 붙이는 아이템 스티커 (아이콘 타일 대신) */
const TASK_STICKER: Record<TodayTask['kind'], string> = {
  profile: 'badge',
  discovery: 'coffee',
  goal: 'laptop',
  research: 'roundglasses',
  roadmap: 'scarf',
  quest: 'certframe',
  interview: 'mic',
  practice: 'headset',
  debrief: 'badge',
  daily: 'headset',
  dday: 'gradcap',
  deadline: 'certframe',
  retry: 'mic',
};

export function TodayPage() {
  const j = useJourney();
  // 목표 카드의 회사 정보와 로고를 뒤에서 미리 받아, 목표를 열자마자 보이게 한다 (카드에는 로고가 없어서 로고도 받는다)
  usePrefetchList(j.goals.slice(0, 3).map((g) => ({ company: g.company, location: g.posting?.location ?? '', url: g.posting?.url || undefined, logo: true })));
  const delta = statDelta(j.stats, j.yesterday);
  const wantsJobs = hasInterest(jobInterest(j.profile, j.goals));
  // 첫 일주일에는 핵심 고리만 (lib/firstWeek.ts). 할 일 고르는 순서는 lib/todayFocus.ts 한곳에 있다
  const week = useFirstWeek();
  const { main, rest: others, quiet } = pickToday(j, week);
  // 내 준비 카드의 면접 준비 줄이 이미 자소서 질문 하나를 짚으니, 아래 목록에는 다시 두지 않는다
  const showPrep = !quiet && (j.cards.length > 0 || j.goals.length > 0);
  const rest = showPrep ? others.filter((t) => !t.href.includes('/ask/')) : others;
  const grew = Object.values(delta).some((d) => (d ?? 0) > 0);
  // 어제는 아무것도 없었다면 오늘 시작한 것
  const firstDay = Object.values(j.yesterday).every((v) => !v);

  // 새로 생긴 아이템이 있으면 선물 상자로 하나씩 보여 준다
  const avatar = j.avatar ?? DEFAULT_AVATAR;
  const seen = new Set(avatar.seen ?? ['room']);
  const gift = j.unlocked.find((w) => !seen.has(w.id)) ?? null;
  // 레벨업 창이 떠 있거나 막 닫혔으면 선물 상자는 조금 기다렸다가 띄운다
  const giftFree = useCelebrationFree();
  const openGift = (wear: boolean) => {
    if (!gift) return;
    j.setAvatar({ ...avatar, seen: [...seen, gift.id], equip: wear ? { ...j.equip, [gift.slot]: gift.id } : j.equip });
  };

  return (
    <div className="today">
      {/* 맨 위에는 지금 할 일 하나와 이유 한 줄, 주 버튼 하나만. 나머지는 모두 그 아래 */}
      <TodayFocus task={main} quiet={quiet} />
      {gift && giftFree && <GiftModal item={gift} onWear={() => openGift(true)} onLater={() => openGift(false)} />}
      <section className="stage-scene has-bg" aria-label="내 햄스터" style={{ ['--stage-bg' as string]: `url(${bgSrc(j.equip.bg ?? 'room')})` }}>
        <SceneFx bg={j.equip.bg ?? 'room'} />
        <div className="scene-sky" aria-hidden>
          <span className="cloud c1" />
          <span className="cloud c2" />
        </div>
        <div className="scene-top">
          <span className="lv-badge">Lv.{j.level.level}</span>
          <span className="stage-name">{j.level.stageName}</span>
          {/* 첫 일주일에는 상점을 꺼내지 않는다 (해바라기씨는 그동안에도 쌓인다) */}
          {!week.focus && (
            <a className="dress-btn seed-btn" href="#/me/avatar/shop" aria-label={`해바라기씨 ${j.seeds}개, 상점 열기`}>
              <SeedIcon size={15} /> {j.seeds.toLocaleString('ko-KR')}
            </a>
          )}
          <a className="dress-btn" href="#/me/avatar">
            꾸미기
          </a>
        </div>

        <div className="bubble-say bubble-say--short" key={main?.title ?? 'none'}>
          <p>{hamsterLine(main, j.profile.name, quiet)}</p>
        </div>

        <div className="scene-hamster">
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={320} happy={grew} equip={j.equip} />
        </div>
        <div className="scene-floor" aria-hidden />

        <XpGauge level={j.level} />
      </section>

      <div className="page today-body">
        {/* 모의면접은 이 앱의 중심이라 늘 위쪽에 큰 입구를 둔다. 지금 할 일이 이미 모의면접이면 겹치지 않게 뺀다 */}
        {!quiet && main?.kind !== 'interview' && !main?.href.includes('/practice') && <MockHero place="today" />}
        <div className="pills">
          {(Object.keys(STAT_LABEL) as (keyof GrowthStats)[]).map((k) => (
            <StatPill key={k} k={k} value={j.stats[k]} delta={delta[k]} />
          ))}
        </div>
        <WeekRow />
        {grew && !quiet && <p className="grew-line">{firstDay ? '시작한 첫날부터 자랐어요. 이 기세로 하나만 더 해 봐요!' : '어제보다 자랐어요. 이 기세로 하나만 더 해 봐요!'}</p>}
        <DemoNote />
        <EveNotice />
        <TodayDocCard />
        {/* 이력서 준비, 면접 준비, 모든 과정을 내 데이터로 한 줄씩. 아무것도 넣기 전에는 위 할 일이 첫 걸음을 맡는다 */}
        {showPrep && <MyPrep />}

        {rest.length > 0 && (
          <section>
            <h2>이것도 해 볼 수 있어요</h2>
            <div className="tasks">
              {rest.slice(0, 2).map((t) => {
                return (
                  // 이력서 채우기는 다른 할 일보다 중요해서 보라색으로 눈에 띄게 둔다
                  <a key={`${t.kind}-${t.title}`} href={t.href} className={t.kind === 'profile' ? 'task task--key' : 'task'}>
                    <img className="sticker" src={itemSrc(TASK_STICKER[t.kind] ?? 'coffee')} alt="" aria-hidden loading="lazy" decoding="async" />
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

        <WhileWaiting />

        {!j.goals.length && wantsJobs && <TodayJobs />}

        {j.goals.length > 0 && (
          <section>
            <div className="section-head">
              <h2>내 목표</h2>
              <a href="#/goals" className="link-btn">
                모두 보기
              </a>
            </div>
            <div className="goal-strip">
              {j.goals.slice(0, 3).map((g) => {
                const mine = j.quests.filter((q) => q.goalId === g.id);
                const status = goalStatusLine(g, {
                  questsDone: mine.filter((q) => q.status === 'done').length,
                  questsActive: mine.filter((q) => q.status === 'accepted').length,
                  sessionsDone: j.sessions.filter((s) => s.goalId === g.id && s.answers.length).length,
                });
                return (
                  <a key={g.id} href={`#/goal/${g.id}`} className="card card--link goal-mini">
                    <strong>{g.company}</strong>
                    <span className="muted small">{g.role}</span>
                    <span className="small">{status}</span>
                  </a>
                );
              })}
            </div>
          </section>
        )}
        {/* 첫 일주일은 핵심 고리만. 성장 기록은 쌓인 뒤에 의미가 있다 */}
        {!week.focus && <GrowthCard place="today" />}
      </div>
    </div>
  );
}

/** 오늘 화면 맨 위: 지금 할 일 하나, 내 기록을 짚은 이유 한 줄, 주 버튼 하나 */
function TodayFocus({ task, quiet }: { task: FocusTask | null; quiet: boolean }) {
  if (!task)
    return (
      <section className="today-focus" aria-label="지금 할 일">
        <span className="today-focus-tag">지금 할 일</span>
        <strong className="today-focus-title">오늘 할 일은 다 했어요</strong>
        <p className="today-focus-why">3분 면접 한 문제로 감을 이어 가요.</p>
        <a className="btn btn--primary today-focus-go" href="#/practice">
          연습하러 가기 <ChevronRight size={18} />
        </a>
      </section>
    );
  const Icon = TASK_ICON[task.kind] ?? Mic;
  return (
    <section className={`today-focus ${quiet ? 'today-focus--quiet' : ''}`} aria-label="지금 할 일" key={task.href}>
      <span className="today-focus-tag">
        <Icon size={15} aria-hidden /> 지금 할 일
      </span>
      <strong className="today-focus-title">{task.title}</strong>
      <p className="today-focus-why">{task.why}</p>
      {!quiet && <RecallChip screen="today" ctx={{ screen: 'today', href: task.href }} />}
      <a className="btn btn--primary today-focus-go" href={task.href}>
        {task.kind === 'retry' ? '다시 답하기' : task.kind === 'debrief' ? '적어 두기' : '시작하기'} <ChevronRight size={18} />
      </a>
    </section>
  );
}

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];

/** 이번 주 연습한 날. 연속 기록 대신 지난주의 나와 비교해서, 하루 쉬어도 잃는 게 없다 */
function WeekRow() {
  const j = useJourney();
  const w = weekPractice(j.sessions);
  if (!w.thisWeek && !w.lastWeek) return null;
  const todayIdx = (new Date().getDay() + 6) % 7;
  const line =
    w.thisWeek === 0
      ? `지난주엔 ${w.lastWeek}일 연습했어요. 오늘 한 문제로 이번 주를 시작해요.`
      : w.lastWeek && w.thisWeek > w.lastWeek
        ? `이번 주 ${w.thisWeek}일 연습했어요. 벌써 지난주보다 ${w.thisWeek - w.lastWeek}일 더 했어요.`
        : `이번 주 ${w.thisWeek}일 연습했어요.${w.lastWeek ? ` 지난주는 ${w.lastWeek}일이었어요.` : ''}`;
  return (
    <div className="week-row" aria-label={line}>
      <div className="week-dots" aria-hidden>
        {w.days.map((on, i) => (
          <span key={i} className={`week-dot ${on ? 'on' : ''} ${i === todayIdx ? 'is-today' : ''}`}>
            {WEEKDAYS[i]}
          </span>
        ))}
      </div>
      <p className="small muted">{line}</p>
    </div>
  );
}

/** 선물 상자: 눌러서 열면 아이템이 튀어나온다 */
function GiftModal({ item, onWear, onLater }: { item: WardrobeItem; onWear: () => void; onLater: () => void }) {
  const [open, setOpen] = useState(false);
  // 무대 위 말풍선이나 애니메이션 층에 가리지 않도록 화면 맨 위에 띄운다
  return (
    <Dialog backdrop="gift-backdrop" className="gift-card" label="선물이 도착했어요" onClose={onLater}>
      {!open ? (
        <>
          <p className="gift-title">선물이 도착했어요!</p>
          <button
            className="gift-box"
            onClick={() => {
              setOpen(true);
              confetti(60);
            }}
            aria-label="선물 열기"
          >
            <Gift size={88} strokeWidth={1.6} />
          </button>
          <p className="muted small">눌러서 열어 보세요</p>
        </>
      ) : (
        <>
          <div className="gift-burst" aria-hidden>
            {Array.from({ length: 12 }).map((_, i) => (
              <i key={i} style={{ transform: `rotate(${i * 30}deg)` }} />
            ))}
          </div>
          <img className={`gift-item ${item.slot === 'bg' ? 'gift-item-bg' : ''}`} src={item.slot === 'bg' ? bgSrc(item.id) : itemSrc(item.id)} alt="" />
          <p className="gift-title">{item.name}</p>
          <p className="gift-story">{item.story}</p>
          <div className="row center">
            <button className="btn btn--primary" onClick={onWear}>
              {item.slot === 'bg' ? '배경 바꾸기' : '바로 입어 보기'}
            </button>
            <button className="btn btn--ghost" onClick={onLater}>
              나중에
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/** 아직 목표가 없을 때: 나에게 맞는 공고 두 개를 바로 보여 주고, 고르면 목표로 이어진다 */
function TodayJobs() {
  const j = useJourney();
  const rec = useRecommended(j.profile, j.goals);
  const [open, setOpen] = useState<AnyJob | null>(null);
  const toGoal = useGoalFromJob();
  if (!rec.loading && !rec.jobs?.length) return null;
  return (
    <section>
      <div className="section-head">
        <h2>나에게 맞는 공고</h2>
        <a href="#/jobs" className="link-btn">
          모두 보기
        </a>
      </div>
      <div className="job-list">{rec.jobs?.slice(0, 2).map((x) => <JobRow key={x.id} job={x} onOpen={setOpen} />)}</div>
      {open && (
        <JobSheet
          job={open}
          onClose={() => setOpen(null)}
          action={{ label: '목표로 만들기', run: toGoal }}
        />
      )}
    </section>
  );
}
