import { coverLetterText, LETTER_INSIGHT, letterQuestion, type Goal, type LetterFollowUp, type ProviderId } from '@cc/core';
import { api } from './api.ts';
import { saveSession, uid, useSettings } from './store.ts';
import { useJourney } from './journey.ts';
import { useBusy } from './useBusy.ts';
import { go } from './router.ts';
import { targetOf } from './goalPrep.ts';

/**
 * 내 자소서 문장에서 나온 질문으로 면접을 시작한다.
 * 하나만 고르면 꼬리질문과 전체 정리 없이 답 평가가 끝나자마자 결과로 간다 (session.single).
 */
/** replace: 거쳐 가는 주소(#/goal/<id>/ask/<번호>)에서 열 때. 뒤로 가기가 다시 여기로 와서 면접을 또 열지 않게 */
export function startLetterPractice(goal: Goal, picks: { item: LetterFollowUp; index: number }[], provider: ProviderId, replace = false) {
  const questions = picks.map(({ item, index }) => letterQuestion(item, index));
  const id = uid();
  saveSession({
    id,
    createdAt: new Date().toISOString(),
    provider,
    target: targetOf(goal, { questionCount: questions.length }),
    insight: goal.research ?? LETTER_INSIGHT,
    questions,
    answers: [],
    status: 'in-progress',
    goalId: goal.id,
    kind: 'goal',
    single: questions.length === 1 || undefined,
  });
  if (replace) window.location.replace(`#/interview/${id}`);
  else go(`interview/${id}`);
}

/** 서류가 바뀌었는지 알아보는 짧은 값 */
function docKey(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return `${text.length}:${h}`;
}

/** 내 서류에서 면접관이 물을 질문 뽑기. 목표 ④ 면접 연습과 자소서 화면이 함께 쓴다 */
export function useLetterQuestions(goal: Goal, update: (patch: Partial<Goal>) => void) {
  const [settings] = useSettings();
  const j = useJourney();
  const { busy, error, run, cancel } = useBusy();
  // 이 공고용 자소서를 먼저 읽고, 이력서와 포트폴리오를 함께 본다
  const doc = [coverLetterText(goal), j.profile.resumeText, j.profile.portfolioText].filter(Boolean).join('\n\n');
  const list = goal.docFollowUps ?? [];
  // 질문을 뽑을 때 AI가 함께 본 완성도. 그 뒤로 서류가 바뀌었으면 지난 판단은 보여 주지 않는다
  const readiness = goal.docReadiness?.docKey === docKey(doc) ? goal.docReadiness : undefined;
  const make = () =>
    run(async (signal) => {
      const r = await api.docFollowUps({ provider: settings.provider, company: goal.company, role: goal.role, docText: doc }, signal);
      update({ docFollowUps: r.items, docReadiness: r.readiness ? { ...r.readiness, docKey: docKey(doc) } : undefined });
    });
  return { doc, list, readiness, make, busy, error, cancel };
}
