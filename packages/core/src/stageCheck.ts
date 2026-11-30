import type { Debrief, Goal, InterviewRound, ReminderPlan } from './journey.ts';
import { daysUntil, localDay } from './date.ts';
import { pickBy, type NotifyCopy } from './notifyCopy.ts';
import { closeByDate, docReminders, docResultAskOn } from './docWait.ts';

/**
 * 전형 확인: 날짜가 지났는데 다음 소식이 없는 목표에 한 가지씩 묻는다.
 * - 서류 마감이 지났는데 지원 표시가 없으면 "냈나요?" (안 냈으면 목표를 지운다)
 * - 냈으면 일주일 뒤부터 "서류 결과 나왔나요?" (붙었으면 면접 종류와 날짜, 날짜는 미정이어도 된다)
 * - 면접 날짜가 미정이면 며칠마다 "날짜 나왔나요?"
 * - 면접 날이 지나면 "결과 나왔나요?" (붙었으면 다음 면접이나 최종 합격, 면접이 몇 번이든 이어서 묻는다)
 * 앱을 열 때 물어보고, 같은 질문을 앱 밖 알림으로도 예약한다.
 */

export type InterviewFormat = '실무진 면접' | '팀 면접' | '임원 면접' | '인성 면접' | '기술 면접' | 'PT 면접' | '토론 면접' | '영어 면접' | 'AI 면접' | '컬처핏 면접';
export const INTERVIEW_FORMATS: InterviewFormat[] = ['실무진 면접', '팀 면접', '기술 면접', '인성 면접', '컬처핏 면접', 'PT 면접', '토론 면접', '영어 면접', 'AI 면접', '임원 면접'];

export interface FormatStrategy {
  /** 누가 앞에 앉는지 */
  who: string;
  /** 이 면접이 보려는 것 */
  focus: string;
  tips: string[];
}

export const FORMAT_STRATEGY: Record<InterviewFormat, FormatStrategy> = {
  '실무진 면접': {
    who: '같이 일할 팀장과 선배',
    focus: '들어오면 바로 일을 맡길 수 있는지',
    tips: ['이력서에 쓴 프로젝트 하나를 처음부터 끝까지 설명할 수 있게 준비해요.', '내가 직접 한 부분과 팀이 한 부분을 나눠서 말해요.', '공고의 주요 업무를 해 봤다면 그때 쓴 방법과 결과를 숫자로 말해요.'],
  },
  '팀 면접': {
    who: '함께 일할 팀원 여러 명',
    focus: '이 사람과 같이 일하고 싶은지',
    tips: ['한 사람만 보지 말고 질문한 사람과 다른 분들께도 고루 눈을 맞춰요.', '의견이 달랐던 일을 어떻게 풀었는지 이야기를 하나 준비해요.', '팀이 일하는 방식을 묻는 역질문을 하나 챙겨 가요.'],
  },
  '기술 면접': {
    who: '현업 개발자나 전문가',
    focus: '아는 것을 얼마나 깊이 설명하는지',
    tips: ['모르는 건 모른다고 말하고, 어떻게 찾아볼지를 덧붙여요.', '답을 말하기 전에 생각하는 순서를 소리 내어 말해요.', '내 프로젝트에서 고른 기술을 왜 골랐는지 설명할 수 있게 해요.'],
  },
  '인성 면접': {
    who: '인사 담당자',
    focus: '태도와 가치관이 회사와 맞는지',
    tips: ['힘들었던 일 하나와 그때 배운 점을 짧게 준비해요.', '회사 인재상에 맞는 내 경험을 두세 개 골라 둬요.', '꾸미기보다 솔직하게, 한 답은 1분 안으로 말해요.'],
  },
  '컬처핏 면접': {
    who: '다른 팀 동료나 리더',
    focus: '회사가 일하는 방식과 잘 맞는지',
    tips: ['회사 블로그나 채용 페이지에서 일하는 방식을 읽고 가요.', '내가 일하기 좋았던 환경과 그 이유를 말할 수 있게 해요.', '맞지 않는 점이 있어도 어떻게 맞춰 갈지를 이야기해요.'],
  },
  'PT 면접': {
    who: '실무진과 임원',
    focus: '주어진 문제를 정리해서 잘 전달하는지',
    tips: ['결론을 먼저 말하고 이유를 세 가지로 나눠요.', '발표 시간을 재면서 두 번 연습해요.', '예상 질문 세 개를 미리 적어 두고 답을 준비해요.'],
  },
  '토론 면접': {
    who: '다른 지원자들과 면접관',
    focus: '남의 말을 듣고 함께 결론을 내는지',
    tips: ['이기려 하기보다 앞 사람 말을 정리하고 내 의견을 더해요.', '말이 끊기면 진행을 맡아 흐름을 정리해 봐요.', '이유는 하나라도 분명하게 말해요.'],
  },
  '영어 면접': {
    who: '외국인 직원이나 영어가 편한 면접관',
    focus: '영어로 일할 수 있는지',
    tips: ['자기소개와 지원 동기를 영어로 소리 내어 연습해요.', '어려운 단어보다 짧고 쉬운 문장으로 말해요.', '못 알아들었으면 다시 물어봐도 괜찮아요.'],
  },
  'AI 면접': {
    who: '화면 속 AI',
    focus: '표정과 목소리, 답이 짜임새 있는지',
    tips: ['카메라를 눈높이에 두고 조용하고 밝은 곳에서 봐요.', '답은 결론부터, 30초에서 1분 사이로 말해요.', '게임 문제는 연습판으로 미리 손에 익혀요.'],
  },
  '임원 면접': {
    who: '임원이나 대표',
    focus: '오래 함께할 사람인지, 왜 이 회사인지',
    tips: ['이 회사여야 하는 이유를 한 문장으로 말할 수 있게 해요.', '입사 뒤 3년 안에 하고 싶은 일을 구체적으로 말해요.', '최근 회사 소식 하나를 읽고 내 생각을 정리해 가요.'],
  },
};

/** 다음 면접 차수 */
export function nextRound(round: InterviewRound | undefined): InterviewRound {
  if (!round || round === '서류' || round === '인적성') return '1차 면접';
  return round === '1차 면접' ? '2차 면접' : '임원 면접';
}

export type StageCheckKind = 'applied' | 'docResult' | 'interviewDate' | 'interviewResult';

export interface StageCheck {
  kind: StageCheckKind;
  goalId: string;
  title: string;
  body: string;
  /** 결과를 묻는 면접의 차수와 종류 */
  round?: InterviewRound;
  format?: InterviewFormat;
}

/** 서류를 냈다면 결과를 묻기 시작할 날 (공고에 적힌 발표일, 없으면 마감과 낸 날 중 늦은 날에서 일주일 뒤. docWait.ts) */
function docAskFrom(goal: Goal, now = new Date()): string {
  return docResultAskOn(goal, now);
}

/** 서류 결과 묻기. 정리하기로 한 날이 되면 그만 기다려도 된다고 말한다. 사용자가 언제든 열 수 있게 따로 둔다 */
export function docResultCheck(goal: Goal, now = new Date()): StageCheck {
  const co = goal.company;
  if (localDay(now) >= closeByDate(goal, now))
    return { kind: 'docResult', goalId: goal.id, title: `${co} 결과 알려 주세요`, body: '오늘이 정리하기로 한 날이에요. 연락이 없었다면 여기서 넘어가도 괜찮아요.' };
  return { kind: 'docResult', goalId: goal.id, title: `${co} 서류 결과 나왔나요?`, body: '붙었다면 면접 날짜를 같이 넣어 둘게요. 아직 날짜를 몰라도 괜찮아요.' };
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + n));
}

/** 지금 이 목표에 물어볼 것. 없으면 null */
export function stageCheck(goal: Goal, now = new Date()): StageCheck | null {
  if (goal.archivedAt) return null;
  const today = localDay(now);
  const co = goal.company;
  const snoozed = (kind: StageCheckKind) => goal.stageSnooze?.kind === kind && goal.stageSnooze.until > today;

  // 1. 서류 마감이 지났는데 낸 표시가 없다
  const deadline = goal.posting?.deadline;
  if (deadline && !goal.application && !goal.interviewDate && !goal.interviewTbd && !(goal.debriefs ?? []).length && daysUntil(deadline, now) < 0) {
    return { kind: 'applied', goalId: goal.id, title: `${co} 서류 냈나요?`, body: `${deadline} 마감이 지났어요. 안 냈다면 목표에서 지울게요.` };
  }

  // 2. 냈는데 결과를 아직 모른다
  if (goal.application?.status === 'applied' && !goal.application.result && !goal.interviewDate && !goal.interviewTbd && !(goal.debriefs ?? []).length) {
    if (today >= docAskFrom(goal, now) && !snoozed('docResult')) return docResultCheck(goal, now);
    return null;
  }

  // 3. 면접은 잡혔는데 날짜를 아직 모른다
  if (goal.interviewTbd && !goal.interviewDate) {
    if (snoozed('interviewDate')) return null;
    const round = goal.interviewRound ?? '1차 면접';
    return { kind: 'interviewDate', goalId: goal.id, title: `${co} ${round} 날짜 나왔나요?`, body: '날짜를 넣으면 전날 밤과 시작 전에 알려 드리고 준비 순서를 짜 드려요.', round, format: goal.interviewFormat };
  }

  // 4. 면접 날이 지났는데 결과가 없다
  if (goal.interviewDate && goal.interviewDate < today) {
    const record = debriefFor(goal);
    if (record && record.outcome !== 'waiting') return null;
    if (snoozed('interviewResult')) return null;
    const round = record?.round ?? goal.interviewRound ?? '1차 면접';
    const format = record?.format ?? goal.interviewFormat;
    return { kind: 'interviewResult', goalId: goal.id, title: `${co} ${format ?? round} 결과 나왔나요?`, body: '결과를 남겨 두면 다음 면접까지 이어서 챙겨 드려요.', round, format };
  }
  return null;
}

/** 지금 면접 날짜에 해당하는 복기 */
function debriefFor(goal: Goal): Debrief | undefined {
  return (goal.debriefs ?? []).find((d) => d.date === goal.interviewDate) ?? (goal.debriefs ?? []).find((d) => d.date >= goal.interviewDate);
}

/** 물어볼 것들. 급한 순서(서류 낸 여부 → 면접 결과 → 날짜 → 서류 결과) */
export function pendingStageChecks(goals: Goal[], now = new Date()): StageCheck[] {
  const order: StageCheckKind[] = ['applied', 'interviewResult', 'interviewDate', 'docResult'];
  return goals
    .map((g) => stageCheck(g, now))
    .filter((c): c is StageCheck => !!c)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

/** 다음 면접 정보 (날짜를 모르면 date를 비운다) */
export interface NextInterview {
  round: InterviewRound;
  format?: InterviewFormat;
  date: string;
  time?: string;
}

export type StageAnswer =
  | { kind: 'applied'; applied: boolean }
  | { kind: 'docResult'; result: 'pass'; next: NextInterview }
  | { kind: 'docResult'; result: 'fail' | 'silent' }
  | { kind: 'interviewDate'; date: string; time?: string; format?: InterviewFormat }
  | { kind: 'interviewResult'; result: 'pass'; next: NextInterview | 'final' }
  | { kind: 'interviewResult'; result: 'fail' }
  | { kind: 'later'; check: StageCheckKind };

/** 다시 물을 때까지 기다리는 날 */
const SNOOZE_DAYS: Record<StageCheckKind, number> = { applied: 1, docResult: 3, interviewDate: 2, interviewResult: 3 };

function nextInterviewPatch(next: NextInterview, now: Date): Partial<Goal> {
  return {
    interviewRound: next.round,
    interviewFormat: next.format,
    interviewDate: next.date,
    interviewTime: next.date ? next.time ?? '' : '',
    interviewTbd: !next.date,
    // 방금 날짜를 모른다고 했으니 날짜는 며칠 뒤에 묻는다
    stageSnooze: next.date ? undefined : { kind: 'interviewDate', until: addDays(localDay(now), SNOOZE_DAYS.interviewDate) },
  };
}

/**
 * 답을 목표에 반영할 바꿈. 서류를 안 냈으면 'delete' (목표를 지운다).
 * 서류에서 떨어졌으면 보관한다(기록은 남긴다).
 */
export function answerStageCheck(goal: Goal, answer: StageAnswer, now = new Date()): Partial<Goal> | 'delete' {
  const at = now.toISOString();
  switch (answer.kind) {
    case 'later':
      return { stageSnooze: { kind: answer.check, until: addDays(localDay(now), SNOOZE_DAYS[answer.check]) } };
    case 'applied':
      return answer.applied ? { application: { status: 'applied', at } } : 'delete';
    case 'docResult':
      // 떨어졌거나 연락 없이 끝났으면 보관하고, 돌아보기는 다음 날 아침에 권한다 (바로 보고 싶으면 화면에서 바로 열 수 있다)
      if (answer.result !== 'pass')
        return {
          application: { ...goal.application, status: 'applied', at: goal.application?.at ?? at, result: 'fail', ...(answer.result === 'silent' ? { noNews: true } : {}) },
          archivedAt: at,
          stageSnooze: undefined,
          docReview: { ...goal.docReview, remindOn: addDays(localDay(now), 1) },
        };
      return { application: { ...goal.application, status: 'applied', at: goal.application?.at ?? at, result: 'pass' }, ...nextInterviewPatch(answer.next, now) };
    case 'interviewDate':
      return { interviewDate: answer.date, interviewTime: answer.time ?? '', interviewTbd: false, stageSnooze: undefined, ...(answer.format ? { interviewFormat: answer.format } : {}) };
    case 'interviewResult': {
      const prev = debriefFor(goal);
      const round = prev?.round ?? goal.interviewRound ?? '1차 면접';
      const outcome = answer.result;
      const final = answer.result === 'pass' && answer.next === 'final';
      const record: Debrief = { ...(prev ?? { id: `d-${goal.interviewDate}-${goal.id}`, date: goal.interviewDate, round, questions: [], note: '' }), outcome, format: prev?.format ?? goal.interviewFormat, ...(final ? { final: true } : {}) };
      const debriefs = [record, ...(goal.debriefs ?? []).filter((d) => d.id !== record.id)];
      if (answer.result === 'pass' && answer.next !== 'final') return { debriefs, ...nextInterviewPatch(answer.next, now) };
      return { debriefs, stageSnooze: undefined };
    }
  }
}

// ───────── 앱 밖 알림 ─────────

const lines = (co: string, kind: StageCheckKind, what: string): NotifyCopy[] =>
  kind === 'applied'
    ? [
        { title: `${co} 서류 냈나요?`, body: '마감이 지났어요. 냈는지 알려 주면 다음 준비로 넘어가요.' },
        { title: `${co} 마감이 지났어요`, body: '냈다면 표시해 주세요. 안 냈다면 목표를 정리해 드릴게요.' },
      ]
    : kind === 'docResult'
      ? [
          { title: `${co} 서류 결과 나왔나요?`, body: '붙었다면 면접 날짜를 넣어 두세요. 날짜는 미정이어도 괜찮아요.' },
          { title: `${co} 소식 있었나요?`, body: '서류 결과를 알려 주면 면접 준비를 바로 시작할게요.' },
        ]
      : kind === 'interviewDate'
        ? [
            { title: `${co} ${what} 날짜 정해졌나요?`, body: '날짜를 넣으면 그날에 맞춰 준비 순서를 짜 드려요.' },
            { title: `${co} ${what} 언제예요?`, body: '날짜가 나왔다면 알려 주세요. 전날 밤에 챙겨 드릴게요.' },
          ]
        : [
            { title: `${co} ${what} 결과 나왔나요?`, body: '붙었다면 다음 면접을, 아쉽다면 다음 목표를 같이 챙겨요.' },
            { title: `${co} ${what}, 소식 있었나요?`, body: '결과를 남겨 두면 다음 면접까지 이어서 도와 드려요.' },
          ];

/**
 * 전형 확인 알림. 지금 물어볼 것이 있거나 곧 생길 목표에 며칠 간격으로 두세 번만 예약한다.
 * 저녁 7시에 보낸다 (앱을 열면 같은 질문이 화면에 뜬다).
 */
export function stageReminders(goals: Goal[], now = new Date()): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  const at = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, 19, 0);
  };
  const add = (g: Goal, kind: StageCheckKind, days: string[], what = '') => {
    const after = g.stageSnooze?.kind === kind ? g.stageSnooze.until : '';
    days
      .filter((d) => d >= after)
      .forEach((day, i) => {
        const when = at(day);
        if (when.getTime() <= now.getTime()) return;
        const copy = pickBy(lines(g.company, kind, what), `${kind}-${g.id}-${i}`);
        out.push({ id: `stage-${kind}-${g.id}-${i}`, at: when.toISOString(), title: copy.title, body: copy.body, url: '/#/today' });
      });
  };
  for (const g of goals) {
    if (g.archivedAt) continue;
    const deadline = g.posting?.deadline;
    const noNews = !g.interviewDate && !g.interviewTbd && !(g.debriefs ?? []).length;
    if (deadline && !g.application && noNews) add(g, 'applied', [addDays(deadline, 1), addDays(deadline, 3)]);
    else if (g.application?.status === 'applied' && !g.application.result && noNews) {
      // 서류 결과는 docReminders가 따로 (처음 묻는 날과 정리하는 날, 하루 하나)
    } else if (g.interviewTbd && !g.interviewDate) {
      const from = g.stageSnooze?.kind === 'interviewDate' ? g.stageSnooze.until : addDays(localDay(now), 3);
      add(g, 'interviewDate', [from, addDays(from, 4), addDays(from, 8)], g.interviewRound ?? '면접');
    } else if (g.interviewDate) {
      const record = debriefFor(g);
      if (record && record.outcome !== 'waiting') continue;
      add(g, 'interviewResult', [addDays(g.interviewDate, 3), addDays(g.interviewDate, 7)], g.interviewFormat ?? g.interviewRound ?? '면접');
    }
  }
  out.push(...docReminders(goals, now));
  return out;
}
