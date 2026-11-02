import { companyName, filled, isGoalJob, roleTitle, type Goal, type JobPosting } from '@cc/core';
import { removeGoal, uid, useGoals } from './store.ts';
import { jobDetail } from './jobs.ts';
import { go } from './router.ts';
import { toast } from './celebrate.ts';
import { cancelPrep } from './goalPrep.ts';

/**
 * 공고를 고르면 바로 목표를 만든다. 공고에 회사, 직무, 본문, 마감일이 다 있으니 더 묻지 않는다.
 * 공고 본문 고치기와 알고 있는 면접 질문, 면접 날짜는 목표 화면에서 넣는다.
 * 같은 공고로 만든 목표가 있으면 알려 주고 그 목표로 간다. 잘못 눌렀으면 토스트에서 되돌린다.
 */
export function useGoalFromJob() {
  const [goals, setGoals] = useGoals();
  return (job: JobPosting) => {
    const existing = goals.find((g) => isGoalJob(job, [g]));
    if (existing) {
      toast('이미 만든 목표예요', `${existing.company} ${existing.role} 목표로 갈게요`);
      return go(`goal/${existing.id}`);
    }
    const goal: Goal = {
      id: uid(),
      company: companyName(job.company),
      // 직무는 [신입] 같은 앞 꼬리표를 떼고 넣는다 (원래 이름은 posting.role에 남겨 같은 공고인지 가릴 때 쓴다)
      role: roleTitle(job.role),
      postingText: job.postingText,
      extraNotes: '',
      interviewDate: '',
      createdAt: new Date().toISOString(),
      posting: {
        source: job.source,
        url: job.url,
        deadline: job.deadline,
        location: filled(job.location) || undefined,
        role: job.role,
        career: filled(job.career) || undefined,
        skills: job.skills.length ? job.skills.slice(0, 12) : undefined,
      },
    };
    const from = window.location.hash;
    setGoals((list) => [goal, ...list]);
    go(`goal/${goal.id}`);
    toast('목표를 만들었어요', `${goal.company} ${goal.role}`, {
      ms: 6000,
      action: {
        label: '되돌리기',
        run: () => {
          cancelPrep(goal.id);
          removeGoal(goal.id);
          if (window.location.hash === `#/goal/${goal.id}`) window.location.hash = from && !from.startsWith('#/goal/') ? from : '#/goals';
        },
      },
    });
    // 목록에서 받은 본문이 짧으면 상세를 읽어 뒤에서 채운다 (사용자가 아직 고치지 않았을 때만)
    if (!job.hasDetail) {
      void jobDetail(job.id).then((d) => {
        if (!d?.postingText || d.postingText.length <= job.postingText.length) return;
        setGoals((list) => list.map((g) => (g.id === goal.id && g.postingText === job.postingText ? { ...g, postingText: d.postingText } : g)));
      });
    }
  };
}
