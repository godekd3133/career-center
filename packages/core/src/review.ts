import { createEmptyCard, fsrs, generatorParameters, Rating, type Card, type FSRS, type Grade } from 'ts-fsrs';
import { daysUntil, localDay } from './date.ts';

/**
 * 아쉬웠던 질문을 언제 다시 물을지 정한다 (FSRS, Anki가 쓰는 간격 반복 알고리즘. ts-fsrs 5.4).
 * 저장해 둔 카드 상태 없이, 그 질문에 답한 기록을 처음부터 다시 돌려서 다음 차례를 계산한다.
 * - 날짜는 달력 날짜로 센다 (밤 11시에 답하고 다음 날 아침에 열어도 다음 날로 본다)
 * - 점수가 낮을수록 빨리, 좋아질수록 점점 길게 다시 묻는다
 * - 면접 날이 정해져 있으면 다음 차례가 면접 전날을 넘지 않게 하고(maximum_interval과 dueDay 자르기), 면접이 가까울수록 더 잘 기억하도록(request_retention) 자주 묻는다
 * - 면접 날이 없으면 잘 답해서 다음 차례가 일주일 넘게 벌어질 때, 있으면 면접 날까지 기억이 남을 것으로 보일 때 익힌 것으로 보고 그만 묻는다
 */

/** 이 정도로 다음 차례가 멀어지고 마지막 답이 괜찮았으면 그만 묻는다 (면접 날이 없을 때) */
const MASTERED_DAYS = 7;

/** 면접까지 남은 날로 정한 간격 반복 설정. daysLeft가 없거나 이미 지났으면 기본값 */
export function reviewParams(daysLeft: number | null | undefined): { maximum_interval: number; request_retention: number } {
  if (daysLeft == null || daysLeft < 0) return { maximum_interval: 36500, request_retention: 0.9 };
  // 다음 차례는 늦어도 면접 전날. 오늘이나 내일이 면접이면 하루 간격
  const maximum_interval = Math.max(1, daysLeft - 1);
  const request_retention = daysLeft <= 3 ? 0.95 : daysLeft <= 7 ? 0.93 : 0.9;
  return { maximum_interval, request_retention };
}

const schedulers = new Map<string, FSRS>();
/** 하루 안의 짧은 반복 없이 날짜 단위로만 잡는다. 같은 기록이면 늘 같은 날이 나오게 흔들기도 끈다 */
function schedulerFor(daysLeft: number | null | undefined): FSRS {
  const p = reviewParams(daysLeft);
  const key = `${p.maximum_interval}:${p.request_retention}`;
  let s = schedulers.get(key);
  if (!s) {
    s = fsrs(generatorParameters({ enable_short_term: false, enable_fuzz: false, ...p }));
    schedulers.set(key, s);
  }
  return s;
}

/** 답변 점수(0~100)를 FSRS 평가로 바꾼다 */
export function reviewGrade(score: number): Grade {
  if (score < 60) return Rating.Again;
  if (score < 70) return Rating.Hard;
  if (score < 85) return Rating.Good;
  return Rating.Easy;
}

export interface ReviewTry {
  at: string;
  /** 잴 수 없었던 답(내용 점수가 없는 답)은 null. 차례 계산에서 뺀다 */
  score: number | null;
}

export interface ReviewState {
  /** 다시 물을 날 (YYYY-MM-DD) */
  dueDay: string;
  mastered: boolean;
  reviews: number;
  /** now 시점에 아직 기억하고 있을 확률 0~1 (ts-fsrs get_retrievability). 낮을수록 먼저 묻는다 */
  retrievability: number;
}

export interface ReviewOptions {
  /** 면접 날 (YYYY-MM-DD). 없으면 기본 설정 */
  interviewDay?: string | null;
  /** 기억 확률을 잴 시각 (기본: 지금) */
  now?: Date;
}

/** 하루를 그날 정오로 맞춘다. 몇 시에 답했는지와 상관없이 날짜로만 간격을 잰다 */
const noonOf = (d: string | Date) => new Date(`${typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : localDay(d)}T12:00:00`);

/** 답한 기록(오래된 순)으로 다음 차례를 낸다. 잴 수 있는 답이 없으면 null */
export function reviewState(tries: ReviewTry[], opts: ReviewOptions = {}): ReviewState | null {
  const scored = tries.filter((t): t is { at: string; score: number } => t.score !== null);
  if (!scored.length) return null;
  const interviewDay = opts.interviewDay ?? null;
  // 답한 그날 면접까지 남았던 날로 설정을 고른다 (면접이 다가올수록 간격이 짧아진다)
  const leftOn = (at: string | Date) => (interviewDay ? daysUntil(interviewDay, noonOf(at)) : null);
  let card: Card = createEmptyCard(noonOf(scored[0].at));
  for (const t of scored) card = schedulerFor(leftOn(t.at)).next(card, noonOf(t.at), reviewGrade(t.score)).card;
  const last = scored[scored.length - 1];
  const now = opts.now ?? new Date();
  const leftNow = leftOn(now);
  const scheduler = schedulerFor(leftNow);
  const goodLast = last.score >= 70;
  const mastered =
    leftNow == null || leftNow < 0
      ? goodLast && card.scheduled_days >= MASTERED_DAYS
      : // 면접 날까지 바라는 만큼 기억이 남으면 그만 묻는다
        goodLast && scheduler.get_retrievability(card, noonOf(interviewDay!), false) >= reviewParams(leftNow).request_retention;
  // ts-fsrs는 Easy 간격을 Good 간격보다 하루 넘게 잡느라 maximum_interval을 넘길 때가 있다. 면접 전날을 넘지 않게 한 번 더 자른다
  let dueDay = localDay(card.due);
  if (interviewDay && daysUntil(interviewDay, noonOf(last.at)) >= 0) {
    const eve = new Date(noonOf(interviewDay));
    eve.setDate(eve.getDate() - 1);
    const nextDay = new Date(noonOf(last.at));
    nextDay.setDate(nextDay.getDate() + 1);
    const cap = localDay(eve > nextDay ? eve : nextDay);
    if (dueDay > cap) dueDay = cap;
  }
  return {
    dueDay,
    mastered,
    reviews: scored.length,
    retrievability: scheduler.get_retrievability(card, noonOf(now), false),
  };
}
