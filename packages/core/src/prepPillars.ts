import type { Experience, InterviewSession } from './types.ts';
import { activeGoals, deadlineGuide, type Goal, type Quest } from './journey.ts';
import { daysUntil } from './date.ts';
import { goalLetterText } from './form.ts';
import { letterQuote, nextLetterQuestion } from './letterQuestions.ts';

/**
 * 오늘 화면 "내 준비" 카드의 세 줄: 이력서 준비, 면접 준비, 모든 과정.
 * 줄마다 내 경험 카드, 내 자소서 문장, 내 남은 날처럼 내가 넣은 것만 짚는다. 지어낸 말이나 일반론은 쓰지 않는다.
 */

export type PillarKey = 'resume' | 'interview' | 'schedule';

export interface Pillar {
  key: PillarKey;
  label: string;
  /** 내 데이터로 쓴 한 줄 */
  line: string;
  href: string;
}

export const PILLAR_LABEL: Record<PillarKey, string> = { resume: '이력서 준비', interview: '면접 준비', schedule: '모든 과정' };

export function prepPillars(args: { goals: Goal[]; cards: Experience[]; sessions: InterviewSession[]; quests: Quest[]; today?: Date }): Pillar[] {
  const today = args.today ?? new Date();
  const goals = activeGoals(args.goals);
  const withLetter = goals.find((g) => goalLetterText(g));

  // 이력서 준비: 경험 카드 몇 장, 이 회사에 쓴 자소서
  const letterPart = withLetter
    ? withLetter.submittedLetter?.text.trim()
      ? `${withLetter.company}에 낸 자소서`
      : `${withLetter.company} 자소서 ${(withLetter.formRewrite?.items ?? []).filter((i) => i.text.trim()).length}문항`
    : '';
  const resume: Pillar = {
    key: 'resume',
    label: PILLAR_LABEL.resume,
    line: args.cards.length ? [`경험 카드 ${args.cards.length}장`, letterPart].filter(Boolean).join(', ') : '내 경험 하나부터 카드로 만들어요',
    href: withLetter ? `#/goal/${withLetter.id}/form` : args.cards.length ? '#/me/cards' : '#/me/discover',
  };

  // 면접 준비: 아직 말로 답하지 않은 내 자소서 문장, 없으면 연습한 횟수
  const ask = goals.map((g) => ({ g, next: nextLetterQuestion(g, args.sessions) })).find((x) => x.next);
  const spoken = args.sessions.filter((s) => s.answers.some((a) => a.transcript.trim())).length;
  const interview: Pillar = ask?.next
    ? { key: 'interview', label: PILLAR_LABEL.interview, line: `"${letterQuote(ask.next.item.sentence)}", 아직 말로 답하지 않았어요`, href: `#/goal/${ask.g.id}/ask/${ask.next.index}` }
    : withLetter && !withLetter.docFollowUps?.length
      ? { key: 'interview', label: PILLAR_LABEL.interview, line: `${withLetter.company} 자소서에서 나올 질문을 찾아 드려요`, href: `#/goal/${withLetter.id}/form` }
      : { key: 'interview', label: PILLAR_LABEL.interview, line: spoken ? `면접 연습 ${spoken}번 했어요` : '아직 소리 내어 답해 본 적이 없어요', href: '#/practice' };

  // 모든 과정: 가장 가까운 면접이나 서류 마감, 남은 과제
  const dated = goals
    .map((g) => ({ g, days: g.interviewDate ? daysUntil(g.interviewDate, today) : null, deadline: deadlineGuide(g, today) }))
    .filter((x) => (x.days !== null && x.days >= 0) || (x.deadline && x.deadline.daysLeft >= 0))
    .sort((a, b) => (a.days ?? a.deadline?.daysLeft ?? 99) - (b.days ?? b.deadline?.daysLeft ?? 99))[0];
  const left = dated ? args.quests.filter((q) => q.goalId === dated.g.id && q.status === 'accepted').length : 0;
  const when = dated
    ? dated.days !== null && dated.days >= 0
      ? dated.days === 0
        ? `오늘 ${dated.g.company} 면접`
        : `${dated.g.company} 면접까지 ${dated.days}일`
      : dated.deadline!.daysLeft === 0
        ? `오늘 ${dated.g.company} 서류 마감`
        : `${dated.g.company} 서류 마감까지 ${dated.deadline!.daysLeft}일`
    : '';
  const schedule: Pillar = {
    key: 'schedule',
    label: PILLAR_LABEL.schedule,
    line: when ? [when, left ? `남은 과제 ${left}개` : ''].filter(Boolean).join(', ') : goals.length ? `${goals[0].company} 일정을 넣으면 거꾸로 세어 챙겨요` : '가고 싶은 공고를 고르면 일정을 챙겨요',
    href: dated ? `#/goal/${dated.g.id}/prepare` : goals.length ? `#/goal/${goals[0].id}` : '#/jobs',
  };

  return [resume, interview, schedule];
}
