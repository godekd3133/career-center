import { withAppliedVersion, type Goal } from '@cc/core';
import { uid, updateProfile } from './store.ts';

/** 지원했다고 표시할 때, 이 회사에 낸 이력서 버전을 알아서 남긴다 (resumeVersion.ts) */
export function rememberAppliedResume(goal: Pick<Goal, 'id' | 'company' | 'role'>) {
  updateProfile((p) => withAppliedVersion(p, goal, new Date().toISOString(), uid()));
}
