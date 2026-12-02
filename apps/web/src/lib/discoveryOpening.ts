import { useEffect } from 'react';
import { digestProfile, discoveryCardRefs, discoverySources, type DiscoveryTurn } from '@cc/core';
import { api } from './api.ts';
import { useSettings } from './store.ts';
import { useJourney } from './journey.ts';

type DiscoveryArgs = Omit<Parameters<typeof api.discovery>[0], 'messages'>;

/** 미리 받아 둔 첫 질문은 이 시간 동안만 쓴다 */
const KEEP_MS = 30 * 60 * 1000;
const opening = new Map<string, { at: number; turn: Promise<DiscoveryTurn> }>();

/**
 * 대화로 경험 찾기에 넘기는 내 정보. 면접 연습에서 왔으면 그 공고를 함께 넘긴다.
 * focus: 양식 맞춤 쓰기에서 모자란 문항 때문에 왔으면 그 문항과 모자란 것. 그 경험부터 묻게 맨 앞에 둔다
 */
export function useDiscoveryArgs(forDocGoalId?: string, focus?: string): DiscoveryArgs {
  const [settings] = useSettings();
  const j = useJourney();
  const docGoal = forDocGoalId ? j.goals.find((g) => g.id === forDocGoalId) : undefined;
  const hintGoal = docGoal ?? j.goals[0];
  // 이력서와 포트폴리오, 예전 자소서는 원문으로 따로 넘겨 거기 적힌 경험부터 묻게 한다
  const sources = discoverySources(j.profile);
  // 지원 목표 직무를 먼저, 그다음 희망 직무. 직무마다 면접관이 캐묻는 것으로 묻게 한다
  const roles = [...new Set([docGoal?.role ?? '', ...j.goals.filter((g) => !g.archivedAt).map((g) => g.role), ...j.profile.desiredRoles].map((r) => r.trim()).filter(Boolean))].slice(0, 4);
  return {
    provider: settings.provider,
    roles,
    profileDigest: digestProfile({ ...j.profile, experiences: [], resumeText: '', portfolioText: '' }),
    sources,
    cards: discoveryCardRefs(j.cards),
    existingTitles: j.cards.map((c) => c.title),
    goalHint: [focus ? `지금은 이 자소서 문항에 쓸 경험을 찾고 있어요. 이것부터 물어 주세요: ${focus}` : '', hintGoal ? `${hintGoal.company} ${hintGoal.role}` : '', docGoal?.docReadiness?.missing.length ? `서류에 더 채울 내용: ${docGoal.docReadiness.missing.join(', ')}` : '']
      .filter(Boolean)
      .join(' / ')
      .slice(0, 400),
  };
}

function fresh(key: string) {
  const hit = opening.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit;
  opening.delete(key);
  return undefined;
}

/** 첫 질문을 미리 받아 둔다. 같은 내 정보로 이미 받고 있으면 다시 묻지 않는다 */
export function prefetchOpening(args: DiscoveryArgs) {
  const key = JSON.stringify(args);
  if (fresh(key)) return;
  const turn = api.discovery({ ...args, messages: [] });
  opening.set(key, { at: Date.now(), turn });
  turn.catch(() => opening.delete(key));
}

/** 미리 받아 둔 첫 질문을 꺼낸다. 한 번 꺼내면 다음에는 새로 묻는다 */
export function takeOpening(args: DiscoveryArgs): Promise<DiscoveryTurn> | undefined {
  const key = JSON.stringify(args);
  const hit = fresh(key);
  opening.delete(key);
  return hit?.turn;
}

/** 화면이 뜨고 한가할 때 첫 질문을 미리 받아 둔다 */
export function usePrefetchOpening(forDocGoalId?: string) {
  const args = useDiscoveryArgs(forDocGoalId);
  const key = JSON.stringify(args);
  useEffect(() => {
    const t = setTimeout(() => prefetchOpening(args), 800);
    return () => clearTimeout(t);
  }, [key]);
}
