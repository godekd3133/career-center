import { z } from 'zod';
import { localDay } from './date.ts';
import { isCheckItem } from './evalCheck.ts';
import type { InterviewSession } from './types.ts';
import { goalSessions, quoteInPosting, type Debrief, type Goal, type Quest } from './journey.ts';

/**
 * 지원 돌아보기: 한 공고의 전형이 최종 합격이나 탈락으로 끝나면, 햄스터가 몇 가지를 묻고 리포트를 만든다.
 * - 타임라인은 앱에 쌓인 기록으로만 만든다 (AI가 쓰지 않는다)
 * - 질문 고르기와 리포트 쓰기는 AI가 한다. 프롬프트와 다듬기는 서버 retro.ts 한곳에 둔다 (나중에 Decision AI로 옮긴다)
 */

// ───────── AI 응답 스키마 ─────────

export const RetroQuestions = z.object({
  questions: z
    .array(
      z.object({
        id: z.string(),
        text: z.string().describe('햄스터가 지원자에게 묻는 짧은 질문 하나. 친근한 해요체, 40자 안팎'),
        about: z.string().describe('이 질문을 고른 이유가 된 앱 기록 한 줄 (예: "1차 면접 복기에서 아쉬웠다고 한 질문")'),
        suggestions: z.array(z.string()).describe('눌러서 바로 답할 수 있는 짧은 보기 0~3개. 지원자 기록에 있는 말로만'),
      }),
    )
    .describe('3~5개, 묻는 순서대로'),
});
export type RetroQuestions = z.infer<typeof RetroQuestions>;

export const RetroReport = z.object({
  headline: z.string().describe('이번 지원을 한 문장으로. 점수나 평가 말투 없이'),
  gaps: z
    .array(
      z.object({
        practiced: z.string().describe('연습에서 한 것 (앱 기록에 있는 것만)'),
        real: z.string().describe('실제 전형에서 일어난 것'),
        realQuote: z.string().describe('실제 전형 이야기를 지원자가 쓴 말 그대로 옮긴 구절 (복기나 대화 답에서). 없으면 빈 문자열'),
        lesson: z.string().describe('여기서 배울 것 한 문장'),
      }),
    )
    .describe('연습과 실제의 차이 1~3개. 기록이나 대화에 나온 것만'),
  worked: z.array(z.string()).describe('연습이 실제로 통한 부분 0~3개. 지원자가 말한 것만'),
  takeaways: z
    .array(
      z.object({
        title: z.string().describe('다음 지원에 가져갈 것. 행동이 드러나는 짧은 문장'),
        how: z.string().describe('다음 공고에서 어떻게 할지 한두 문장'),
      }),
    )
    .describe('정확히 3개, 중요한 순서'),
  nextQuestions: z
    .array(
      z.object({
        question: z.string().describe('다음 공고 면접에서 바로 연습할 질문'),
        why: z.string().describe('이번 지원의 어떤 일 때문에 이 질문인지 한 문장'),
      }),
    )
    .describe('2~3개'),
  closing: z.string().describe('햄스터가 건네는 마지막 한마디. 짧게'),
});
export type RetroReport = z.infer<typeof RetroReport>;

// ───────── 앱에 저장하는 기록 ─────────

export type RetroOutcome = 'pass' | 'fail';

export interface RetroAnswer {
  question: string;
  answer: string;
}

/** 목표에 남기는 돌아보기. 결과가 바뀌면(탈락 뒤 다른 전형에서 합격 등) 다시 만들 수 있다 */
export interface Retro {
  outcome: RetroOutcome;
  /** 어느 복기에 대한 돌아보기인지 */
  debriefId: string;
  answers: RetroAnswer[];
  report: RetroReport;
  createdAt: string;
}

// ───────── 언제 돌아보기를 여는지 ─────────

/** 마지막 전형. 이 전형에 붙으면 최종 합격으로 본다 */
export const FINAL_ROUND = '임원 면접';

const latestDebrief = (goal: Pick<Goal, 'debriefs'>): Debrief | undefined =>
  (goal.debriefs ?? []).slice().sort((a, b) => b.date.localeCompare(a.date))[0];

/**
 * 이 공고의 전형이 끝났는지. 마지막 복기가 탈락이면 fail,
 * 합격이면서 마지막 전형이거나 "최종 합격"으로 표시했으면 pass. 아직 진행 중이면 null.
 */
export function retroOutcome(goal: Pick<Goal, 'debriefs'>): { outcome: RetroOutcome; debrief: Debrief } | null {
  const d = latestDebrief(goal);
  if (!d) return null;
  if (d.outcome === 'fail') return { outcome: 'fail', debrief: d };
  if (d.outcome === 'pass' && (d.final || d.round === FINAL_ROUND)) return { outcome: 'pass', debrief: d };
  return null;
}

// ───────── 타임라인: 앱 기록에서만 ─────────

export type TimelineKind = 'posting' | 'research' | 'compare' | 'quest' | 'document' | 'apply' | 'practice' | 'debate' | 'round';

export interface TimelineItem {
  /** YYYY-MM-DD. 날짜를 남기지 않은 기록은 null (순서만 맞춘다) */
  date: string | null;
  kind: TimelineKind;
  title: string;
  detail: string;
}

const day = (iso: string | undefined) => (iso ? localDay(iso) : null);
const ROUND_OUTCOME: Record<Debrief['outcome'], string> = { waiting: '결과 기다리는 중', pass: '합격', fail: '불합격' };

/** 준비 과정을 날짜 순으로. 회사 분석처럼 날짜가 없는 기록은 공고 저장 바로 뒤에 둔다 */
export function retroTimeline(goal: Goal, sessions: InterviewSession[], quests: Quest[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  const created = day(goal.createdAt);
  items.push({ date: created, kind: 'posting', title: '공고를 목표로 저장', detail: `${goal.company} ${goal.role}` });
  if (goal.research) {
    const traits = goal.research.talentTraits.map((t) => t.trait).slice(0, 4);
    items.push({ date: created, kind: 'research', title: '회사 알아보기', detail: traits.length ? `인재상 ${traits.join(', ')}` : '회사와 직무를 알아봤어요' });
  }
  if (goal.roadmap) {
    const weak = goal.roadmap.gaps.filter((g) => g.coverage !== 'covered').length;
    items.push({ date: created, kind: 'compare', title: '나와 비교하기', detail: weak ? `채울 곳 ${weak}군데를 찾았어요` : '요건을 거의 다 채웠어요' });
  }
  for (const q of quests.filter((q) => q.goalId === goal.id && q.status === 'done'))
    items.push({ date: day(q.doneAt), kind: 'quest', title: '준비 과제 끝냄', detail: q.title });
  const written = goal.formRewrite?.items.filter((i) => i.text.trim()) ?? [];
  if (goal.formRewrite && written.length) items.push({ date: day(goal.formRewrite.updatedAt), kind: 'document', title: '자소서 쓰기', detail: `문항 ${written.length}개` });
  if (goal.application?.status === 'applied') items.push({ date: day(goal.application.at), kind: 'apply', title: '서류 냈어요', detail: '' });
  for (const s of goalSessions(sessions, goal.id).filter((s) => s.answers.length)) {
    const scored = s.answers.filter((a) => a.feedback);
    const detail = s.summary?.nextOne ? `다음에 고칠 점: ${s.summary.nextOne}` : `${s.answers.length}문항 답했어요`;
    items.push({ date: day(s.createdAt), kind: 'practice', title: scored.length ? `모의면접 ${s.answers.length}문항` : '모의면접', detail });
  }
  for (const d of goal.debates ?? []) items.push({ date: d.date.slice(0, 10), kind: 'debate', title: '토론 면접 연습', detail: d.topic });
  for (const d of goal.debriefs ?? [])
    items.push({ date: d.date, kind: 'round', title: `${d.round} ${ROUND_OUTCOME[d.outcome]}`, detail: d.questions.length ? `받은 질문 ${d.questions.length}개` : '' });
  // 날짜가 없으면 바로 앞 기록 자리에 둔다. 같은 날이면 넣은 순서 그대로
  let last = '';
  const keyed = items.map((it, i) => ({ it, i, key: (last = it.date ?? last) }));
  return keyed.sort((a, b) => a.key.localeCompare(b.key) || a.i - b.i).map((x) => x.it);
}

// ───────── AI에 넘길 기록 요약 ─────────

/**
 * 돌아보기 AI가 볼 앱 기록. 지어내지 않도록 AI는 이 글과 대화 답만 사실로 쓴다.
 * 길이는 서버 한도(20000자) 안으로 자른다.
 */
export function retroDigest(goal: Goal, sessions: InterviewSession[], quests: Quest[]): string {
  const out: string[] = [];
  out.push(`회사: ${goal.company} / 직무: ${goal.role}`);
  if (goal.postingText) out.push(`[공고 요약]\n${goal.postingText.slice(0, 1500)}`);
  if (goal.research) {
    out.push(`[회사 알아보기] 인재상: ${goal.research.talentTraits.map((t) => t.trait).join(', ')}`);
    if (goal.research.roleExpectations.length) out.push(`직무 기대역량: ${goal.research.roleExpectations.join(', ')}`);
  }
  if (goal.roadmap) {
    const gaps = goal.roadmap.gaps.filter((g) => g.coverage !== 'covered').map((g) => `${g.target}(${g.coverage === 'none' ? '경험 없음' : '약함'})`);
    if (gaps.length) out.push(`[나와 비교하기] 채울 곳: ${gaps.join(', ')}`);
  }
  const done = quests.filter((q) => q.goalId === goal.id && q.status === 'done');
  if (done.length) out.push(`[끝낸 준비 과제] ${done.map((q) => q.title).join(' / ')}`);
  const cover = goal.formRewrite?.items.filter((i) => i.text.trim()) ?? [];
  if (cover.length) out.push(`[자소서 문항] ${cover.map((i) => i.question).join(' / ')}`);
  const practice = goalSessions(sessions, goal.id).filter((s) => s.answers.length);
  if (practice.length) {
    out.push(`[모의면접 ${practice.length}번]`);
    for (const s of practice.slice(-6)) {
      const qs = s.answers.map((a) => {
        const imp = a.feedbackDisputed ? undefined : a.feedback?.improvements.find((x) => !isCheckItem(x));
        return `- ${a.question.text}${imp ? ` (보강점: ${imp})` : ''}`;
      });
      out.push(`${localDay(s.createdAt)}${s.summary?.nextOne ? ` 다음에 고칠 점: ${s.summary.nextOne}` : ''}\n${qs.join('\n')}`);
    }
  }
  for (const d of goal.debates ?? []) out.push(`[토론 면접 연습] ${d.topic}`);
  const debriefs = (goal.debriefs ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));
  for (const d of debriefs) {
    const qs = d.questions.map((q) => `- ${q.text}${q.felt === 'meh' ? ' (아쉬웠어요)' : ''}`).join('\n');
    out.push(`[실제 ${d.round} ${d.date}, 결과: ${ROUND_OUTCOME[d.outcome]}]${qs ? `\n받은 질문:\n${qs}` : ''}${d.note ? `\n메모: ${d.note}` : ''}`);
  }
  return out.join('\n\n').slice(0, 20000);
}

/** 실제로 있었던 일을 담은 글 (복기 질문, 메모, 대화 답). realQuote가 여기 있는지로 지어낸 차이를 걸러 낸다 */
export function retroRealText(goal: Pick<Goal, 'debriefs'>, answers: RetroAnswer[]): string {
  const debriefs = (goal.debriefs ?? []).flatMap((d) => [...d.questions.map((q) => q.text), d.note]);
  return [...debriefs, ...answers.map((a) => a.answer)].filter(Boolean).join('\n');
}

/** 짧은 인용도 받는다(복기 질문은 짧다). 띄어쓰기와 문장부호는 무시 */
export function quoteInReal(quote: string, real: string): boolean {
  if (!quote.trim()) return false;
  return quoteInPosting(quote, real);
}
