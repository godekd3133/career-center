import { BookOpen, ChevronRight } from 'lucide-react';
import { EXPERIENCE_GAP_LINE, experienceLoopPick, type InterviewSession } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import '../../experienceLoop.css';

/**
 * 돌아보기에서 경험으로 돌아가는 입구. 약했던 답이 어느 경험 카드 이야기였는지 짚고,
 * 그 경험에서 빈 곳을 대화로 채우러 간다. 채운 카드는 다음 서류와 면접에 그대로 쓰인다
 */
export function ExperienceLoop({ session }: { session: InterviewSession }) {
  const j = useJourney();
  const pick = experienceLoopPick(session, j.cards);
  if (!pick) return null;
  return (
    <a className="exp-loop" href={`#/me/discover/from/${session.id}`}>
      <span className="exp-loop-icon" aria-hidden>
        <BookOpen size={18} />
      </span>
      <span className="exp-loop-body">
        <span className="small muted">{pick.n}번 답{pick.card ? `, '${pick.card.title}' 경험` : ''}</span>
        <strong>{EXPERIENCE_GAP_LINE[pick.gap]}</strong>
        <span className="small muted">{pick.card ? '말을 다듬기 전에 경험부터 채워요. 카드가 채워지면 서류와 다음 면접 질문이 같이 나아져요.' : '이 질문에 쓸 경험 카드가 없어요. 대화로 하나 만들어 두면 다음엔 그 카드로 답해요.'}</span>
      </span>
      <span className="exp-loop-go">
        {pick.card ? '경험 더 꺼내기' : '경험 찾기'} <ChevronRight size={16} aria-hidden />
      </span>
    </a>
  );
}
