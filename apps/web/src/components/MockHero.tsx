import { ChevronRight } from 'lucide-react';
import { daysUntil, localDay, type Goal, type InterviewSession } from '@cc/core';
import { useJourney } from '../lib/journey.ts';
import { Coach } from './Character.tsx';
import '../interviewEntrance.css';

/** 지금 모의면접을 볼 회사: 면접 날짜가 가까운 목표 먼저, 없으면 가장 최근 목표 */
function pickGoal(goals: Goal[]): Goal | undefined {
  const today = localDay(new Date());
  const live = goals.filter((g) => !g.archivedAt);
  const soon = live.filter((g) => g.interviewDate && g.interviewDate >= today).sort((a, b) => a.interviewDate.localeCompare(b.interviewDate));
  return soon[0] ?? live[0];
}

/** 면접이 일주일 안으로 다가온 목표. 오늘 화면이 모의면접 입구를 맨 위로 올린다 */
export function mockSoonGoal(goals: Goal[], now = new Date()): Goal | undefined {
  const g = pickGoal(goals);
  return g?.interviewDate && daysUntil(g.interviewDate, now) >= 0 && daysUntil(g.interviewDate, now) <= 7 ? g : undefined;
}

/** 멈춘 모의면접이 있으면 그 자리에서 이어 본다 (운전 연습은 따로 이어 하기 카드가 있다) */
function pausedMock(sessions: InterviewSession[]): InterviewSession | undefined {
  return sessions.find((s) => s.status === 'in-progress' && s.goalId && s.answers.length > 0 && s.answers.length < s.questions.length && !s.driving && !s.single);
}

/**
 * 앱 곳곳에서 모의면접으로 들어가는 큰 입구. 면접관 햄스터와 함께 "면접장 들어가기" 하나만 둔다.
 * primary가 아니면 버튼을 한 단계 낮춘다 (그 화면의 주 버튼이 따로 있을 때)
 */
export function MockHero({ place }: { place: 'today' | 'practice' }) {
  const j = useJourney();
  const paused = pausedMock(j.sessions);
  const goal = pickGoal(j.goals);
  const last = goal ? j.sessions.filter((s) => s.goalId === goal.id && s.summary).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] : undefined;

  let href: string;
  let title: string;
  let dday = '';
  let why: string;
  let go: string;
  if (paused) {
    href = `#/interview/${paused.id}`;
    title = `${paused.target.company} 모의면접을 이어서 봐요`;
    why = `질문 ${paused.questions.length}개 중 ${paused.answers.length}개에 답하고 멈췄어요. 남은 질문부터 이어 가요.`;
    go = '이어서 들어가기';
  } else if (goal) {
    // 회사를 알아봤으면 설정 화면을 거치지 않고 추천대로 바로 면접장 앞으로 간다
    href = goal.research ? `#/mock/${goal.id}` : `#/goal/${goal.id}/practice`;
    const left = goal.interviewDate ? daysUntil(goal.interviewDate, new Date()) : -1;
    title = `${goal.company} 모의면접`;
    if (left >= 0 && left <= 7) dday = left === 0 ? '오늘' : `D-${left}`;
    why = last?.summary
      ? `지난번 ${last.summary.overallScore}점이었어요. ${goal.company} 질문으로 다시 처음부터 끝까지 봐요.`
      : `${goal.company} ${goal.role} 질문으로 처음부터 끝까지 실제처럼 봐요. 답하면 꼬리질문이 이어져요.`;
    go = '면접장 들어가기';
  } else {
    href = '#/goal/new';
    title = '실전 같은 모의면접';
    why = '가고 싶은 회사를 정하면 그 회사 면접관이 내 서류로 질문해요.';
    go = '회사 정하고 시작하기';
  }

  return (
    <a className={`mock-hero mock-hero--${place}`} href={href}>
      <span className="mock-hero-body">
        <strong className="mock-hero-title">
          {title}
          {dday && <span className="mock-hero-dday">{dday}</span>}
        </strong>
        <p className="mock-hero-why">{why}</p>
        <span className="mock-hero-go">
          {go} <ChevronRight size={18} aria-hidden />
        </span>
      </span>
      <span className="mock-hero-coach" aria-hidden>
        <Coach pose="wave" size={112} />
      </span>
    </a>
  );
}
