import { FileText, MessageCircle } from 'lucide-react';
import { standardResumeParts, type StandardResumePart } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import './resumeVersions.css';

/** 빈 칸마다 채우러 가는 곳. 경험은 대화로, 학력은 이력서 화면에서, 나머지는 내 정보에서 */
const FILL: Record<StandardResumePart, { href: string; label: string }> = {
  experiences: { href: '#/me/discover', label: '대화로 경험 찾기' },
  education: { href: '#/me/resume', label: '학력 넣기' },
  basic: { href: '#/me/profile', label: '내 정보 채우기' },
  strengths: { href: '#/me/profile', label: '내 정보 채우기' },
  motivation: { href: '#/me/profile', label: '내 정보 채우기' },
};

/** 나 탭: 표준 이력서 하나. 공고마다 이력서와 자소서, 면접 질문이 여기서 나온다 */
export function StandardResumeCard() {
  const j = useJourney();
  const { parts, percent, missing } = standardResumeParts(j.profile);
  const next = missing[0] ? FILL[missing[0]] : null;
  const goals = j.goals.filter((g) => !g.archivedAt).length;
  return (
    <section className="card std-resume">
      <div className="std-resume-head">
        <FileText size={20} aria-hidden />
        <strong className="grow">표준 이력서</strong>
        <span className="big-num">{percent}%</span>
      </div>
      <div className="meter" aria-hidden>
        <div className="meter-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="small muted">
        {missing.length
          ? `${parts.filter((x) => !x.done).map((x) => x.label).join(', ')}만 채우면 돼요. 공고마다 처음부터 쓰지 않고 이걸로 맞춰요.`
          : goals
            ? `다 채웠어요. 목표 ${goals}곳의 이력서와 자소서, 면접 질문이 모두 여기서 나와요.`
            : '다 채웠어요. 공고를 고르면 이걸로 이력서와 자소서를 맞춰 드려요.'}
      </p>
      <div className="row">
        {next ? (
          <a className="btn btn--primary btn--sm" href={next.href}>
            {next.href === '#/me/discover' && <MessageCircle size={15} />} {next.label}
          </a>
        ) : (
          <a className="btn btn--primary btn--sm" href={goals ? '#/goals' : '#/jobs'}>
            {goals ? '목표에 맞춰 서류 만들기' : '맞는 공고 보기'}
          </a>
        )}
        <a className="btn btn--ghost btn--sm" href="#/me/profile">
          내 정보와 서류
        </a>
        <a className="btn btn--ghost btn--sm" href="#/me/resume">
          PDF와 Word로 받기
        </a>
      </div>
    </section>
  );
}
