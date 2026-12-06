import {
  daysUntil,
  dailyStreak,
  hasInterest,
  jobInterest,
  localDay,
  PRACTICE_GOAL_ID,
  profileCompleteness,
  queuedPracticeQuestions,
  rehearsalGoal,
  resumeStarted,
  retryDue,
  shortQuestion,
  situationTask,
  todayTasks,
  topWeaknesses,
  withJosa,
  type Goal,
  type TodayTask,
} from '@cc/core';
import type { useJourney } from './journey.ts';
import type { FirstWeek } from './firstWeek.ts';
import { morningDoneByGoal } from './morningDone.ts';

/** 오늘 화면 맨 위의 "지금 할 일 하나". why는 내 기록을 짚어 말하는 이유 한 줄 */
export interface FocusTask extends TodayTask {
  why: string;
}

export interface TodayPick {
  main: FocusTask | null;
  /** 아래 "이것도 해 볼 수 있어요"에 둘 것 */
  rest: TodayTask[];
  /** 면접 보고 온 날: 받은 질문 적어 두기 하나만 조용히 */
  quiet: boolean;
}

type Journey = ReturnType<typeof useJourney>;

/** 첫 일주일에는 핵심 고리와 급한 일정만. 약점 연습, 3분 면접, 과제 몫은 고리를 돈 뒤에 권한다 */
const OFF_LOOP: TodayTask['kind'][] = ['practice', 'daily', 'quest'];
/** 날짜가 걸린 일: 놓치면 되돌릴 수 없어서 가장 앞에 둔다 */
const URGENT: TodayTask['kind'][] = ['dday', 'deadline', 'debrief'];

const goalOf = (goals: Goal[], href: string) => {
  const id = /#\/goal\/([^/]+)/.exec(href)?.[1];
  return id ? goals.find((g) => g.id === id) : undefined;
};

/**
 * 오늘 할 일 하나 고르기. 흩어져 있던 순서를 여기 한곳에 모은다.
 * 할 일 후보는 core의 todayTasks가 만들고(급한 일정, 다시 답하기, 목표별 다음 단계, 약점 연습, 3분 면접),
 * 여기서는 오늘 화면만의 할 일(시작 흐름, 이력서, 내일 면접 30분, 첫 주 핵심 고리)을 끼워 순서를 정한다.
 *
 * 우선순위 (위가 먼저):
 *  0. 면접 보고 온 날: 받은 질문 적어 두기 하나만 (다른 것은 보여 주지 않는다)
 *  1. 내일 면접: 그 회사 면접 연습 30분
 *  2. 날짜가 걸린 일: 지난 면접 복기, 서류 마감 일주일 안, 전형 일정 사흘 안, 면접 D-day 단계 (todayTasks 순서 그대로)
 *  3. 다시 답하지 않은 약한 질문 (최근 사흘 안 면접)
 *  4. 시작 흐름에서 고른 상황의 첫 할 일, 나에 대해 알려 주기, 이력서 초안 (면접이 잡힌 사람은 면접 준비 먼저)
 *  5. 첫 일주일: 핵심 고리의 다음 단계 (목표 → 이 회사 서류 → 모의면접 → 다시 답하기)
 *  6. 나머지 todayTasks 순서: 목표별 회사 알아보기, 나와 비교하기, 계획의 오늘 몫, 첫 모의면접, 약점 연습, 오늘의 3분 면접
 *  끝. 소리 내어 연습한 적이 없으면 1분 말하기 습관 재 보기 (첫 주에는 빼고)
 * 이력서를 덜 채웠으면 "이력서 완성하러 가기"를 고른 하나 바로 다음에 둔다.
 */
export function pickToday(j: Journey, week: FirstWeek, now = new Date()): TodayPick {
  const wantsJobs = hasInterest(jobInterest(j.profile, j.goals));
  const all = todayTasks({ goals: j.goals, cards: j.cards, quests: j.quests, sessions: j.sessions, weakness: j.weakness, hasJobInterest: wantsJobs, dailyMinutes: j.profile.prepMinutesPerDay, today: now, warmupDone: morningDoneByGoal(j.goals) });

  // 0. 면접 본 날
  if (all[0]?.quiet) return { main: { ...all[0], why: whyOf(all[0], j, now) }, rest: [], quiet: true };

  const rehearsal = rehearsalGoal(j.goals, now);
  const rehearsalHref = rehearsal ? `#/goal/${rehearsal.id}/rehearsal` : '';
  const pool = all.filter((t) => t.href !== rehearsalHref && !(week.focus && OFF_LOOP.includes(t.kind)));

  // 1
  const first: TodayTask[] = rehearsal ? [{ kind: 'dday', title: `${rehearsal.company} 면접 연습 30분`, detail: '질문 다섯 개에 답하고 가장 아쉬운 하나를 다시 답해요.', href: rehearsalHref, date: rehearsal.interviewDate }] : [];
  // 2
  const urgent = pool.filter((t) => URGENT.includes(t.kind));
  // 3
  const retry = pool.filter((t) => t.kind === 'retry');
  // 3-1. 지난 면접에서 받았는데 연습 못 한 질문, 떨어진 회사에서 가져온 질문 (이 목표의 면접이 남았을 때만)
  // 주소가 목표 화면이라 같은 목표의 D-day 할 일과 겹쳐도 지우지 않는다
  const queued = new Set<TodayTask>();
  for (const g of j.goals) {
    if (g.archivedAt || (g.interviewDate && daysUntil(g.interviewDate, now) < 0)) continue;
    const qs = queuedPracticeQuestions(g, j.sessions);
    if (!qs.length) continue;
    queued.add(retry[retry.push({ kind: 'retry', title: `${g.company} 면접에 가져온 질문 ${qs.length}개 답해 보기`, detail: `"${shortQuestion(qs[0].text)}"부터 답해 봐요.`, href: `#/goal/${g.id}` }) - 1]);
  }
  // 4
  const comp = profileCompleteness(j.profile);
  const setup: TodayTask[] = [];
  const lead = situationTask(j.profile.situation, j.goals, wantsJobs);
  if (lead) setup.push(lead);
  if (comp.percent === 0) setup.push({ kind: 'profile', title: '나에 대해 알려주기', detail: '하고 싶은 일을 고르면 맞는 공고를 보여 드려요. 이력서가 없어도 괜찮아요.', href: '#/start' });
  const needResume = !resumeStarted(j.profile);
  if (needResume) {
    const resume: TodayTask = { kind: 'profile', title: '질문에 답하며 이력서 초안 만들기', detail: '고르거나 짧게 답하면 학력, 경험, 기술이 이력서 칸에 채워져요.', href: '#/start/resume' };
    // 면접이 잡힌 사람은 면접 준비가 먼저
    setup.splice(j.profile.situation === 'interview' && setup.length ? 1 : 0, 0, resume);
  }
  // 5
  // 상황 할 일이 목표 정하기를 맡았으면 고리의 목표 만들기는 넣지 않는다
  const loop = week.focus && week.loop.task && !(lead && week.loop.task.kind === 'goal') ? [week.loop.task] : [];
  // 6. 목표 정하기를 상황 할 일이나 고리가 맡았으면 todayTasks의 목표 정하기는 뺀다
  const goalTaken = !!lead || loop.some((t) => t.kind === 'goal');
  const others = pool.filter((t) => !URGENT.includes(t.kind) && t.kind !== 'retry' && !(goalTaken && t.kind === 'goal'));
  const tail: TodayTask[] = [];
  if (!week.focus && !j.sessions.length) tail.push({ kind: 'daily', title: '1분 말하기 습관 재 보기', detail: 'AI 없이 바로 재 드려요. 녹음은 저장하지 않아요.', href: '#/start/warmup' });

  const seen = new Set<string>();
  const ordered = [...first, ...urgent, ...retry, ...setup, ...loop, ...others, ...tail].filter((t) => {
    if (queued.has(t)) return true;
    // 같은 할 일은 한 번만. 고리의 모의면접과 목표별 첫 모의면접은 주소가 달라도 같은 일이다
    const key = t.kind === 'interview' ? `interview:${goalOf(j.goals, t.href)?.id ?? t.href}` : t.href;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const [head, ...rest] = ordered;
  // 이력서를 덜 채웠으면 고른 하나 바로 다음에
  const left = comp.missing.filter((m) => m !== '경험 카드');
  if (head && !needResume && comp.percent > 0 && left.length) {
    const more = left.length > 2 ? ` 외 ${left.length - 2}개` : '';
    rest.unshift({ kind: 'profile', title: '이력서 완성하러 가기', detail: `${left.slice(0, 2).join(', ')}${more}만 채우면 돼요.`, href: left.includes('이력서 또는 포트폴리오') ? '#/me/profile/docs' : '#/me/profile' });
  }
  return { main: head ? { ...head, why: whyOf(head, j, now) } : null, rest, quiet: false };
}

/** 이유 한 줄. 일반 문구 대신 내 기록(회사, 날짜, 내가 한 답에서 잰 것)을 짚는다. 짚을 게 없으면 할 일 설명 */
function whyOf(t: TodayTask, j: Journey, now: Date): string {
  const goal = goalOf(j.goals, t.href);
  switch (t.kind) {
    case 'retry': {
      const due = retryDue(j.sessions, now);
      if (due && t.href.includes(due.session.id)) {
        if (due.reason) return `${due.when} ${due.n}번 질문에서 ${due.reason}.`;
        // 내가 한 말은 바로 아래 내 기록 인용 칩(RecallChip)이 날짜와 함께 그대로 보여 줘서, 여기서는 되풀이하지 않는다
        if (due.quote) return `${due.when} ${due.n}번 질문, 다시 답하면 나아진 게 바로 보여요.`;
        return `${due.when} ${due.n}번 질문 "${shortQuestion(due.first.question.text)}", 다시 답하면 나아진 게 바로 보여요.`;
      }
      return t.detail;
    }
    case 'dday': {
      if (!t.date) return t.detail;
      const left = daysUntil(t.date, now);
      const company = goal?.company ?? '';
      const isInterview = !!goal && goal.interviewDate === t.date;
      if (isInterview) return left <= 0 ? `오늘 ${company} 면접이에요.` : left === 1 ? `${company} 면접이 내일이에요. 30분이면 끝나요.` : `${company} 면접까지 ${left}일 남았어요.`;
      if (left <= 0) return t.detail;
      const step = t.step ?? '전형';
      return `${company ? `${company} ` : ''}${step}까지 ${left}일 남았어요.`;
    }
    case 'debrief': {
      if (!goal?.interviewDate) return t.detail;
      const ago = -daysUntil(goal.interviewDate, now);
      return ago <= 0 ? `오늘 본 ${goal.company} 면접, 받은 질문만 적어 두면 돼요.` : `${goal.company} 면접을 본 지 ${ago}일 지났어요. 받은 질문만 먼저 적어 두면 돼요.`;
    }
    case 'interview':
      return goal ? `${goal.company} 질문으로 처음 연습해요. 지금 한 번 해 두면 나아진 게 보여요.` : t.detail;
    case 'research':
      return goal ? `${goal.company} 목표를 만들었어요. 회사부터 알아보면 질문이 이 회사에 맞춰져요.` : t.detail;
    case 'practice': {
      // 연습 결과에서 직접 담은 과제면 담은 날과 끝나는 조건을 짚는다
      const solo = j.quests.find((q) => q.goalId === PRACTICE_GOAL_ID && q.status === 'accepted' && q.title === t.title);
      if (solo) {
        const ago = -daysUntil(localDay(solo.createdAt), now);
        const when = ago <= 0 ? '오늘' : ago === 1 ? '어제' : `${ago}일 전`;
        return `${when} 연습 결과에서 담은 과제예요. 다음 면접에서 ${withJosa(solo.target, '이', '가')} 안 나오면 끝나요.`;
      }
      const w = topWeaknesses(j.weakness, 1)[0];
      return w ? `약점 지도에서 ${withJosa(w.label, '이', '가')} 자주 보여요.` : t.detail;
    }
    case 'daily': {
      const streak = dailyStreak(j.sessions, now);
      return streak > 0 ? `${streak}일째 이어 가고 있어요. 오늘도 한 문제만 해요.` : t.detail;
    }
    default:
      return t.detail;
  }
}
