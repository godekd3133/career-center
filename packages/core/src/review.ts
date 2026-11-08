import { createEmptyCard, fsrs, generatorParameters, Rating, type Grade } from 'ts-fsrs';
import { localDay } from './date.ts';

/**
 * 아쉬웠던 질문을 언제 다시 물을지 정한다 (FSRS, Anki가 쓰는 간격 반복 알고리즘).
 * 저장해 둔 카드 상태 없이, 그 질문에 답한 기록을 처음부터 다시 돌려서 다음 차례를 계산한다.
 * - 날짜는 달력 날짜로 센다 (밤 11시에 답하고 다음 날 아침에 열어도 다음 날로 본다)
 * - 점수가 낮을수록 빨리, 좋아질수록 점점 길게 다시 묻는다
 * - 잘 답해서 다음 차례가 일주일 넘게 벌어지면 익힌 것으로 보고 그만 묻는다
 */

/** 하루 안의 짧은 반복 없이 날짜 단위로만 잡는다. 같은 기록이면 늘 같은 날이 나오게 흔들기도 끈다 */
const scheduler = fsrs(generatorParameters({ enable_short_term: false, enable_fuzz: false }));

/** 이 정도로 다음 차례가 멀어지고 마지막 답이 괜찮았으면 그만 묻는다 */
const MASTERED_DAYS = 7;

/** 답변 점수(0~100)를 FSRS 평가로 바꾼다 */
export function reviewGrade(score: number): Grade {
  if (score < 60) return Rating.Again;
  if (score < 70) return Rating.Hard;
  if (score < 85) return Rating.Good;
  return Rating.Easy;
}

export interface ReviewTry {
  at: string;
  /** 잴 수 없었던 답(글자 수 부족 등)은 null. 차례 계산에서 뺀다 */
  score: number | null;
}

export interface ReviewState {
  /** 다시 물을 날 (YYYY-MM-DD) */
  dueDay: string;
  mastered: boolean;
  reviews: number;
}

/** 하루를 그날 정오로 맞춘다. 몇 시에 답했는지와 상관없이 날짜로만 간격을 잰다 */
const noonOf = (iso: string) => new Date(`${localDay(iso)}T12:00:00`);

/** 답한 기록(오래된 순)으로 다음 차례를 낸다. 잴 수 있는 답이 없으면 null */
export function reviewState(tries: ReviewTry[]): ReviewState | null {
  const scored = tries.filter((t): t is { at: string; score: number } => t.score !== null);
  if (!scored.length) return null;
  let card = createEmptyCard(noonOf(scored[0].at));
  for (const t of scored) card = scheduler.next(card, noonOf(t.at), reviewGrade(t.score)).card;
  const last = scored[scored.length - 1];
  return {
    dueDay: localDay(card.due),
    mastered: last.score >= 70 && card.scheduled_days >= MASTERED_DAYS,
    reviews: scored.length,
  };
}
