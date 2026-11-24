import { confetti } from '../lib/celebrate.ts';
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, ChevronRight, ClipboardPen, FileCheck, Compass, Flag, MessagesSquare, Mic, NotebookPen, Repeat, RotateCcw, Search, SquareCheckBig, Timer, UserRound } from 'lucide-react';
import { rehearsalGoal, hasInterest, jobInterest, profileCompleteness, resumeStarted, situationTask, STAT_LABEL, todayTasks, weekPractice, type GrowthStats, type TodayTask } from '@cc/core';
import { JobRow, JobSheet, type AnyJob } from '../components/Jobs.tsx';
import { useRecommended } from '../lib/jobs.ts';
import { go } from '../lib/router.ts';
import { useJourney, statDelta, goalStatusLine } from '../lib/journey.ts';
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
import '../rehearsal.css';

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

/** 햄스터가 오늘 할 일을 직접 권하는 말 */
function bubbleLine(t: TodayTask | undefined, name: string): string {
  const you = name ? `${name}님, ` : '';
  if (t?.say) return `${you}${t.say}`;
  if (!t) return `${you}오늘은 짧게 연습만 해도 충분해요.`;
  switch (t.kind) {
    case 'profile':
      return `${you}하고 싶은 일부터 알려 줄래요? 맞는 공고를 골라 드릴게요.`;
    case 'discovery':
      return `${you}면접에서 꺼낼 이야기, 같이 찾아볼까요?`;
    case 'goal':
      return `${you}어느 회사에 가고 싶어요? 같이 준비해요!`;
    case 'interview':
      return `${you}이제 소리 내서 연습해 볼 시간이에요!`;
    case 'practice':
      return `${you}자꾸 아쉬웠던 부분, 오늘 한 번 더 연습해 봐요.`;
    case 'debrief':
      return `${you}면접 잘 다녀왔어요? 기억날 때 같이 정리해요!`;
    case 'dday':
      return `${you}${t.title.split(' ')[0]}! 오늘은 "${t.title.split(' ').slice(1).join(' ')}" 하나만 해요.`;
    case 'daily':
      return `${you}오늘의 3분 면접, 딱 한 문제만 해 볼까요?`;
    case 'deadline':
      return t.title.includes('지났') ? `${you}서류 냈어요? 냈다면 표시해 줘요!` : `${you}${t.title}! 잊지 말고 챙겨요.`;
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
  const comp = profileCompleteness(j.profile);
  const wantsJobs = hasInterest(jobInterest(j.profile, j.goals));
  const tasks = todayTasks({ goals: j.goals, cards: j.cards, quests: j.quests, sessions: j.sessions, weakness: j.weakness, hasJobInterest: wantsJobs, dailyMinutes: j.profile.prepMinutesPerDay });
  // 면접 보고 온 날에는 받은 질문 적어 두기 하나만 조용히 (다른 할 일과 응원 말을 더하지 않는다)
  const quiet = tasks[0]?.quiet === true;
  if (!quiet && comp.percent === 0) tasks.unshift({ kind: 'profile', title: '나에 대해 알려주기', detail: '하고 싶은 일을 고르면 맞는 공고를 보여 드려요. 이력서가 없어도 괜찮아요.', href: '#/start' });
  // 시작 흐름에서 고른 상황에 맞는 첫 할 일을 맨 앞에 (목표가 생기기 전까지만)
  const lead = quiet ? null : situationTask(j.profile.situation, j.goals, wantsJobs);
  if (lead) tasks.splice(0, tasks.length, lead, ...tasks.filter((t) => t.kind !== 'goal'));
  // 조금이라도 채웠는데 덜 채운 게 있으면 이력서 채우기를 맨 앞 할 일 바로 다음에 둔다. 경험 카드는 '대화로 경험 찾기'가 따로 권한다
  const left = comp.missing.filter((m) => m !== '경험 카드');
  // 시작 흐름에서 이력서 초안을 나중으로 미뤘으면 첫 할 일로 (면접이 잡힌 사람은 면접 준비 다음에)
  const needResume = !quiet && !resumeStarted(j.profile);
  if (needResume) {
    const at = j.profile.situation === 'interview' && tasks.length ? 1 : 0;
    tasks.splice(at, 0, { kind: 'profile', title: '질문에 답하며 이력서 초안 만들기', detail: '고르거나 짧게 답하면 학력, 경험, 기술이 이력서 칸에 채워져요.', href: '#/start/resume', say: '이력서 초안, 질문 몇 개로 같이 만들어 볼까요?' });
  }
  if (!quiet && !needResume && comp.percent > 0 && left.length) {
    const more = left.length > 2 ? ` 외 ${left.length - 2}개` : '';
    const href = left.includes('이력서 또는 포트폴리오') ? '#/me/profile/docs' : '#/me/profile';
    tasks.splice(1, 0, { kind: 'profile', title: '이력서 완성하러 가기', detail: `${left.slice(0, 2).join(', ')}${more}만 채우면 돼요.`, href });
  }
  // 아직 소리 내서 연습한 적이 없으면, 원할 때 해 볼 수 있게 1분 말하기를 뒤쪽에 둔다 (첫 실행에는 묻지 않는다)
  if (!quiet && !j.sessions.length && !tasks.some((t) => t.href === '#/start/warmup')) tasks.push({ kind: 'daily', title: '1분 말하기 습관 재 보기', detail: 'AI 없이 바로 재 드려요. 녹음은 저장하지 않아요.', href: '#/start/warmup' });
  // 내일 면접이면 맨 위 30분 연습 버튼이 그 일을 맡는다. 같은 할 일이 두 번 보이지 않게 목록에서는 뺀다
  const rehearsal = rehearsalGoal(j.goals);
  if (rehearsal) tasks.splice(0, tasks.length, ...tasks.filter((t) => t.href !== `#/goal/${rehearsal.id}/rehearsal`));
  // 아쉬웠던 질문 다시 답하기는 급한 일정이 없으면 맨 앞에 (시작 흐름 할 일이나 이력서 채우기보다 먼저)
  const retryAt = tasks.findIndex((t) => t.kind === 'retry');
  if (retryAt > 0 && !['dday', 'deadline', 'debrief'].includes(tasks[0].kind)) tasks.unshift(...tasks.splice(retryAt, 1));
  const [main, ...rest] = tasks;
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

  // 면접이 내일이면 맨 위에 그 회사 30분 연습 버튼 하나 (아래 할 일 목록에는 같은 일을 다시 넣지 않았다)
  const soon = rehearsal;

  return (
    <div className="today">
      {soon && (
        <a className="today-rehearsal" href={`#/goal/${soon.id}/rehearsal`}>
          <Mic size={22} />
          <span>
            <strong>{soon.company} 면접 연습</strong>
            <span className="small">내일 면접이에요. 30분이면 끝나요.</span>
          </span>
          <ChevronRight size={20} />
        </a>
      )}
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
          <a className="dress-btn seed-btn" href="#/me/avatar/shop" aria-label={`해바라기씨 ${j.seeds}개, 상점 열기`}>
            <SeedIcon size={15} /> {j.seeds.toLocaleString('ko-KR')}
          </a>
          <a className="dress-btn" href="#/me/avatar">
            꾸미기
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
          <Character avatar={j.avatar ?? DEFAULT_AVATAR} stage={j.level.stage} size={320} happy={grew} equip={j.equip} />
        </div>
        <div className="scene-floor" aria-hidden />

        <XpGauge level={j.level} />
      </section>

      <div className="page today-body">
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
      </div>
    </div>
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
