import { Car, ChevronRight } from 'lucide-react';
import { driveResumeQuestion, latestDrive } from '@cc/core';
import { useSessions } from '../lib/store.ts';
import { go } from '../lib/router.ts';

/** 운전하면서 하다 멈춘 모의면접. 사흘 안에 멈춘 것만 "3번 질문부터 이어서 할까요?"로 보여 준다 */
export function DriveResumeCard({ goalId }: { goalId?: string }) {
  const [sessions] = useSessions();
  const s = latestDrive(sessions, goalId);
  if (!s) return null;
  return (
    <button className="mock-plan drive-resume" onClick={() => go(`interview/${s.id}`)}>
      <span className="opt-label">
        <Car size={14} /> 운전하면서 하던 모의면접
      </span>
      <strong className="mock-plan-title">{driveResumeQuestion(s)}</strong>
      <span className="small muted">
        {s.answers.length}개 답했어요. 이어서 하기 <ChevronRight size={14} />
      </span>
    </button>
  );
}
