import { Copy, FileText, FolderOpen, Mic } from 'lucide-react';
import { useState } from 'react';
import { copyVersionTo, daysUntil, goalDraft, letterQuote, nextLetterQuestion, withJosa, RESUME_TEMPLATES, versionExperienceTitles, versionsOf, versionTitle, type Goal, type ResumeVersion } from '@cc/core';
import { useJourney } from '../../lib/journey.ts';
import { useSettings } from '../../lib/store.ts';
import { startLetterPractice } from '../../lib/letterPractice.ts';
import { go } from '../../lib/router.ts';
import { toast } from '../../lib/celebrate.ts';
import './resumeVersions.css';

export const monthDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

const templateName = (v: Pick<ResumeVersion, 'template'>) => RESUME_TEMPLATES.find((t) => t.id === v.template)?.name ?? '';

/** 버전 한 줄 설명: "10월 5일, 경력기술서, 간편결제 전환율 개선 먼저" */
export function versionLine(v: ResumeVersion): string {
  const first = versionExperienceTitles(v)[0];
  return [monthDay(v.submittedAt ?? v.savedAt), templateName(v), first ? `"${first.length > 16 ? `${first.slice(0, 15)}…` : first}" 먼저` : ''].filter(Boolean).join(', ');
}

/** 남긴 버전을 다른 회사용으로 복제하는 버튼. 회사를 고르면 그 회사용 이력서 화면으로 간다 */
export function CopyToGoal({ version }: { version: ResumeVersion }) {
  const j = useJourney();
  const [open, setOpen] = useState(false);
  const targets = j.goals.filter((g) => g.id !== version.goalId && !g.archivedAt);
  if (!targets.length) return null;
  const copy = (g: Goal) => {
    const had = !!goalDraft(j.profile.resumeVersions, g.id);
    j.setProfile((p) => ({ ...p, resumeVersions: copyVersionTo(p.resumeVersions, version, g, new Date().toISOString()), updatedAt: new Date().toISOString() }));
    toast(`${g.company}용으로 복제했어요`, had ? '고치던 순서를 이 버전으로 바꿨어요' : '이제 이 회사에 맞게 고쳐 보세요');
    go(`me/resume/${g.id}`);
  };
  return (
    <span className="rd-copy">
      <button className="btn btn--ghost btn--sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Copy size={14} /> 다른 회사용으로 복제
      </button>
      {open && (
        <span className="chips rd-copy-list">
          {targets.map((g) => (
            <button key={g.id} className="chip" onClick={() => copy(g)}>
              {g.company}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

/** 남긴 버전 목록. 열어 보기와 다른 회사용으로 복제 */
export function VersionList({ versions }: { versions: ResumeVersion[] }) {
  return (
    <ul className="rd-versions">
      {versions.map((v) => (
        <li key={v.id}>
          <div className="rd-version-text">
            <strong>{versionTitle(v)}</strong>
            <span className="small muted">{versionLine(v)}</span>
          </div>
          <div className="row">
            <a className="btn btn--sm" href={`#/me/resume/${v.goalId}/${v.id}`}>
              <FolderOpen size={14} /> 열기
            </a>
            <CopyToGoal version={v} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * 목표 화면: 이 회사를 위해 준비한 것. 이력서 준비, 면접 준비, 남은 일정을 내 서류와 기록으로 한곳에 보여 준다.
 * 이력서와 자소서 → 자소서 문장에서 나올 질문 → 면접까지 남은 날과 과제 순서로 이어진다.
 */
export function GoalResumeCard({ goal, practice = true, main = false }: { goal: Goal; practice?: boolean; main?: boolean }) {
  const j = useJourney();
  const [settings] = useSettings();
  const list = j.profile.resumeVersions;
  const versions = versionsOf(list, goal.id);
  const draft = goalDraft(list, goal.id);
  const last = versions[0];
  const written = (goal.formRewrite?.items ?? []).filter((it) => it.text.trim()).length;
  const sent = goal.submittedLetter?.text.trim() ?? '';
  const portfolio = goal.portfolio?.draft;
  if (!last && !draft && !written && !sent && !j.cards.length && !j.profile.resumeText) return null;
  const hasDoc = !!(last || draft || written || sent);
  const letter = !!(written || sent);
  const next = nextLetterQuestion(goal, j.sessions);
  const asks = goal.docFollowUps?.length ?? 0;
  const dday = goal.interviewDate ? daysUntil(goal.interviewDate) : null;
  const questsLeft = j.quests.filter((q) => q.goalId === goal.id && q.status === 'accepted').length;
  const plan = [dday !== null && dday >= 0 ? (dday === 0 ? '오늘 면접' : `면접까지 ${dday}일`) : '', questsLeft ? `남은 과제 ${questsLeft}개` : ''].filter(Boolean).join(', ');
  return (
    <section className="card goal-resume">
      <div className="goal-resume-head">
        <FileText size={18} />
        <strong>{withJosa(goal.company, '을', '를')} 위해 준비한 것</strong>
      </div>
      <ul className="goal-docs">
        <li>
          <span className="goal-docs-text">
            <strong>{last ? versionTitle(last) : draft ? versionTitle(draft) : '이력서'}</strong>
            <span className="small muted">{last ? versionLine(last) : draft ? '이 회사용으로 고치고 있어요' : '내 경험 중 공고에 가까운 것을 위로 올려 만들어요'}</span>
          </span>
          <span className="row">
            {last && (
              <a className="btn btn--sm btn--ghost" href={`#/me/resume/${goal.id}/${last.id}`}>
                <FolderOpen size={14} /> 다시 열기
              </a>
            )}
            <a className="btn btn--sm" href={`#/me/resume/${goal.id}`}>
              {last || draft ? '고치기' : '만들기'}
            </a>
          </span>
        </li>
        <li>
          <span className="goal-docs-text">
            <strong>자기소개서</strong>
            <span className="small muted">{sent ? `${goal.company}에 낸 글을 붙였어요` : written ? `${written}문항 썼어요` : '고른 경험으로 한 편, 양식이 있으면 문항마다 써 드려요'}</span>
            {!letter && (
              <a className="small" href={`#/goal/${goal.id}/letter`}>
                이미 냈다면 낸 글 붙여 넣기
              </a>
            )}
          </span>
          <span className="row">
            {written > 0 && (
              <a className="btn btn--sm btn--ghost" href={`#/goal/${goal.id}/probe`}>
                찌를 곳 보기
              </a>
            )}
            <a className="btn btn--sm" href={`#/goal/${goal.id}/form`}>
              {letter ? '보기' : '쓰기'}
            </a>
          </span>
        </li>
        {(portfolio || j.cards.length > 0) && (
          <li>
            <span className="goal-docs-text">
              <strong>포트폴리오</strong>
              <span className="small muted">{portfolio ? `사례 ${portfolio.cases.length}장을 ${goal.company} 색으로 만들었어요` : '내 경험에서 이 공고에 맞는 사례를 골라 회사 색으로 만들어요'}</span>
            </span>
            <span className="row">
              <a className="btn btn--sm" href={`#/goal/${goal.id}/portfolio`}>
                {portfolio ? '보기' : '만들기'}
              </a>
            </span>
          </li>
        )}
        {letter && (
          <li>
            <span className="goal-docs-text">
              <strong>면접 준비</strong>
              <span className="small muted">
                {next ? `"${letterQuote(next.item.sentence)}", 면접관이 먼저 물어봐요` : asks ? `내 자소서 질문 ${asks}개에 모두 말로 답했어요` : '내 자소서에서 나올 질문을 찾아 드려요'}
              </span>
            </span>
            <span className="row">
              {next ? (
                <button className="btn btn--sm" onClick={() => startLetterPractice(goal, [next], settings.provider)}>
                  <Mic size={14} /> 말로 답하기
                </button>
              ) : (
                <a className="btn btn--sm" href={`#/goal/${goal.id}/form`}>
                  {asks ? '다시 보기' : '찾기'}
                </a>
              )}
            </span>
          </li>
        )}
        {plan && (
          <li>
            <span className="goal-docs-text">
              <strong>일정과 과제</strong>
              <span className="small muted">{plan}</span>
            </span>
            <span className="row">
              <a className="btn btn--sm btn--ghost" href={`#/goal/${goal.id}/prepare`}>
                보기
              </a>
            </span>
          </li>
        )}
      </ul>
      {/* 목표 화면이 주 버튼으로 고를 때만 주 버튼, 아니면 보조. 끝난 목표에는 두지 않는다 (pages/Goal.tsx 표) */}
      {practice && hasDoc && goal.research && (
        <a className={`btn btn--sm goal-resume-practice ${main ? 'btn--primary' : ''}`} href={`#/goal/${goal.id}/practice${letter ? '/doc' : ''}`}>
          <Mic size={14} /> 이 서류로 면접 연습하기
        </a>
      )}
      {last && <CopyToGoal version={last} />}
      {versions.length > 1 && <p className="small muted">이 회사에 남긴 이력서가 {versions.length}개 있어요.</p>}
    </section>
  );
}
