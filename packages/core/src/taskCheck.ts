import type { GoalEvent, ReminderPlan } from './journey.ts';
import { daysUntil, localDay } from './date.ts';
import { pickBy, type NotifyCopy } from './notifyCopy.ts';

/**
 * 과제 전형 기간 체크포인트.
 * 사흘짜리 과제에서 둘째 날 밤에야 만들기 시작하고 마지막 날을 겉모습 다듬기에 쓰면
 * "문제 정의와 해결안의 연결이 약하다"는 말을 듣는다. 과제 내용을 같이 만들지는 않고, 세 번만 멈춰 세운다.
 * 1. 1일차 끝: 문제 정의 한 문장 (사용자가 적는다)
 * 2. 2일차 아침: 해결안이 문제와 어떻게 이어지는지 한 줄
 * 3. 내기 직전: 결과물 부분(화면, 장표, 기능)마다 "문제 정의의 어디를 해결해요?"
 * 앱은 적은 글을 평가하지 않는다. 알림은 하루 한 번까지.
 */

export interface TaskPart {
  id: string;
  /** 화면, 장표, 기능 같은 결과물 한 부분의 이름 */
  name: string;
  /** 이 부분이 문제 정의의 어디를 해결하는지 한 줄. 비어 있으면 아직 못 이은 것 */
  solves: string;
}

export interface TaskCheck {
  /** 과제를 받은 날 YYYY-MM-DD */
  start: string;
  problem?: string;
  problemAt?: string;
  link?: string;
  linkAt?: string;
  parts?: TaskPart[];
  /** 내기 직전 확인을 끝낸 시각 */
  checkedAt?: string;
}

export type TaskStepKey = 'problem' | 'link' | 'parts';

export interface TaskStep {
  key: TaskStepKey;
  title: string;
  detail: string;
  /** 이 체크포인트의 날짜와 알림 시각 */
  date: string;
  time: string;
  done: boolean;
  /** 날짜가 됐는지 (오늘이거나 지났다) */
  due: boolean;
}

/** 과제 전형 일정인지 */
export const isTaskEvent = (e: Pick<GoalEvent, 'kind'>) => e.kind === '과제 제출';

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + n));
};

const toMin = (hm?: string) => {
  const m = hm?.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** 내기 전 확인 시각: 마감 시각 2시간 전 (아침 7시보다 이르면 7시), 마감 시각을 모르면 그날 아침 9시 */
function partsTime(due?: string): string {
  const m = toMin(due);
  if (m === null) return '09:00';
  return hm(Math.max(7 * 60, m - 120));
}

/** 이 부분이 아직 문제 정의와 이어지지 않았는지 */
export const partOpen = (p: TaskPart) => !!p.name.trim() && !p.solves.trim();

/** 부분 목록에서 이름이 있는 것만 */
export const namedParts = (t: Pick<TaskCheck, 'parts'>) => (t.parts ?? []).filter((p) => p.name.trim());

/**
 * 체크포인트 세 개. 과제가 하루짜리면 1일차 끝과 2일차 아침이 마감 날과 겹칠 수 있어, 날짜는 마감 날을 넘지 않게 한다.
 */
export function taskSteps(e: Pick<GoalEvent, 'date' | 'time' | 'task'>, now = new Date()): TaskStep[] {
  const t = e.task;
  if (!t?.start) return [];
  const due = e.date;
  const clamp = (d: string) => (d > due ? due : d);
  const today = localDay(now);
  const parts = namedParts(t);
  const steps: Omit<TaskStep, 'due'>[] = [
    {
      key: 'problem',
      title: '1일차 끝: 문제 정의 한 문장',
      detail: '만들기 전에, 이 과제가 풀어야 하는 문제를 한 문장으로 적어요. 누가 어떤 상황에서 무엇 때문에 곤란한지.',
      date: clamp(t.start),
      time: '21:00',
      done: !!t.problem?.trim(),
    },
    {
      key: 'link',
      title: '2일차 아침: 해결안과 문제 잇기',
      detail: '지금 생각한 해결안이 위 문제와 어떻게 이어지는지 한 줄로 써요. 한 줄이 안 나오면 만들기보다 이것부터예요.',
      date: clamp(addDays(t.start, 1)),
      time: '09:00',
      done: !!t.link?.trim(),
    },
    {
      key: 'parts',
      title: '내기 직전: 부분마다 확인',
      detail: '화면이나 장표, 기능마다 "이건 문제 정의의 어디를 해결해요?"에 한 줄로 답해요. 답이 없는 부분은 빼거나 이어 줘요.',
      date: due,
      time: partsTime(e.time),
      done: !!t.checkedAt && parts.length > 0 && !parts.some(partOpen),
    },
  ];
  return steps.map((s) => ({ ...s, due: s.date <= today }));
}

/** 지금 할 체크포인트: 날짜가 된 것 중 아직 안 한 가장 늦은 것. 마감이 지났으면 null */
export function currentTaskStep(e: Pick<GoalEvent, 'date' | 'time' | 'task'>, now = new Date()): TaskStep | null {
  if (!e.task?.start || daysUntil(e.date, now) < 0) return null;
  const open = taskSteps(e, now).filter((s) => s.due && !s.done);
  return open[open.length - 1] ?? null;
}

const COPY: Record<TaskStepKey, ((co: string) => NotifyCopy)[]> = {
  problem: [
    (co) => ({ title: `${co} 과제 1일차 마무리`, body: '만들기 전에 문제 정의를 한 문장으로 적어 둘까요?' }),
    (co) => ({ title: `${co} 과제, 오늘 하나만`, body: '누가 무엇 때문에 곤란한지 한 문장만 적어 두면 내일이 편해요.' }),
  ],
  link: [
    (co) => ({ title: `${co} 과제 2일차 아침`, body: '해결안이 문제 정의와 어떻게 이어지는지 한 줄로 써 봐요.' }),
    (co) => ({ title: `${co} 과제, 만들기 전에 한 줄`, body: '이 해결안이 어제 적은 문제를 어떻게 푸는지 한 줄이면 돼요.' }),
  ],
  parts: [
    (co) => ({ title: `${co} 과제 내기 전에`, body: '부분마다 문제 정의의 어디를 해결하는지 확인해요.' }),
    (co) => ({ title: `${co} 과제 마감 날이에요`, body: '겉모습 다듬기 전에, 부분마다 어떤 문제를 푸는지 한 줄씩 확인해요.' }),
  ],
};

export function taskCopy(company: string, key: TaskStepKey, seed: string): NotifyCopy {
  return pickBy(COPY[key], seed)(company);
}

/** 체크포인트가 겹치는 날엔 뒤 단계 하나만 (내기 직전 > 2일차 아침 > 1일차 끝) */
const RANK: Record<TaskStepKey, number> = { problem: 0, link: 1, parts: 2 };

/**
 * 과제 기간 알림. 이미 적은 체크포인트는 알리지 않고, 하루에 한 번까지만.
 * 시각을 넘긴 것은 부르는 쪽(planReminders)이 거른다. 티 안 나는 알림과 막힌 시간대는 applyNotifyPrefs가 맞춘다.
 */
export function taskReminders(company: string, e: Pick<GoalEvent, 'id' | 'date' | 'time' | 'task'>, url: string, now = new Date()): ReminderPlan[] {
  const byDay = new Map<string, TaskStep>();
  for (const s of taskSteps(e, now)) {
    if (s.done) continue;
    const prev = byDay.get(s.date);
    if (!prev || RANK[s.key] > RANK[prev.key]) byDay.set(s.date, s);
  }
  return [...byDay.values()].map((s) => {
    const id = `task-${s.key}-${e.id}`;
    const [y, m, d] = s.date.split('-').map(Number);
    const [h, mi] = s.time.split(':').map(Number);
    const at = new Date(y, m - 1, d, h, mi);
    const due = toMin(e.time);
    // 내기 직전 확인은 마감 15분 전이 지나면 소용없다
    const latest = s.key === 'parts' && due !== null ? new Date(y, m - 1, d, 0, due - 15) : null;
    return { id, at: at.toISOString(), ...taskCopy(company, s.key, id), url, ...(latest ? { latest: latest.toISOString() } : {}) };
  });
}
