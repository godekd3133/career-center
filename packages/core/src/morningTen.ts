import type { AnswerRecord, Experience, InterviewSession } from './types.ts';
import { ANSWER_KIND, buildEveCard, type Goal, type Quest, type WeaknessMap } from './journey.ts';
import { withJosa } from './jobs.ts';
import { peerQuestionNote, type PeerRoundStat } from './peer.ts';
import { daysUntil, localDay } from './date.ts';
import { detectFillers, fillersCount } from './speech.ts';
import { hasRealSource, isUserPastQuestion, pastQuestionNote } from './pastQuestion.ts';
import { latestRehearsal, retryChanges } from './rehearsal.ts';
import { firstAttempts, pickRetryAnswer, weakestScore } from './retry.ts';

/**
 * 면접 당일 아침 10분 (#/morning/<목표 id>).
 * 면접장 가는 길에 이어폰으로 하는 짧은 연습: 이만큼 준비했다는 말로 시작해서, 질문 셋에 소리 내 답하고
 * 답마다 전날 밤 답과 견준 한 줄을 듣고, 마지막 30초에 내 이야기 하나와 역질문 하나를 듣는다.
 * 여기에는 고르기와 문장 만들기만 둔다 (AI 호출 없음, 화면과 녹음은 앱 쪽).
 * 질문 고르기는 나중에 Decision AI로 옮길 때 morningQuestions만 바꾸면 된다.
 */

export const MORNING_QUESTION_COUNT = 3;

/** 오늘 화면, 알림, 면접 보기 단계에서 이 연습으로 보내는 주소 */
export const morningHref = (goalId: string) => `#/morning/${goalId}`;

/** 오늘이 이 목표의 면접 날인지 (보관한 목표는 빼고). 시작 시각을 적어 뒀으면 그 시각이 지나기 전까지만 */
export function isInterviewDay(goal: Pick<Goal, 'interviewDate' | 'interviewTime' | 'archivedAt'>, now = new Date()): boolean {
  if (goal.archivedAt || !goal.interviewDate || daysUntil(goal.interviewDate, now) !== 0) return false;
  if (!goal.interviewTime) return true;
  const [h, m] = goal.interviewTime.split(':').map(Number);
  if (!Number.isFinite(h)) return true;
  return now.getHours() * 60 + now.getMinutes() < h * 60 + (Number.isFinite(m) ? m : 0);
}

/** 오늘 면접이 있는 목표 하나 (여럿이면 이른 시각부터). 없으면 null */
export function morningGoal(goals: Goal[], now = new Date()): Goal | null {
  return goals.filter((g) => isInterviewDay(g, now)).sort((a, b) => (a.interviewTime || '99:99').localeCompare(b.interviewTime || '99:99'))[0] ?? null;
}

/** 질문이 어디서 왔는지. 화면에는 note만 보이고 이 값은 순서와 테스트에 쓴다 */
export type MorningFrom = 'past' | 'peer' | 'doc' | 'eve' | 'basic';

export interface MorningQuestion {
  id: string;
  text: string;
  from: MorningFrom;
  /** 질문 밑에 붙일 한 줄. 출처를 댈 수 없으면 null (아무 표기도 하지 않는다) */
  note: string | null;
  /** 답하기 전에 떠올릴 것 (자소서 질문의 준비할 말). 없으면 빈 문자열 */
  hint: string;
  timeLimitSec: number;
  /** 같은 질문에 가장 최근에 한 답 (전날 밤 연습 먼저). 없으면 null */
  last: AnswerRecord | null;
}

const norm = (t: string) => t.replace(/[\s?？.,!~'"“”‘’]/g, '').toLowerCase();
const same = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x.length >= 4 && y.length >= 4 && (x === y || x.includes(y) || y.includes(x));
};

/** 이 목표의 연습에서 같은 질문에 한 답. 전날 밤 연습을 먼저, 그다음 최근 연습 */
function lastAnswerFor(text: string, eve: InterviewSession | null, sessions: InterviewSession[], goalId: string): AnswerRecord | null {
  const ordered = [...(eve ? [eve] : []), ...sessions.filter((s) => s.goalId === goalId && s !== eve).sort((a, b) => b.createdAt.localeCompare(a.createdAt))];
  for (const s of ordered) {
    const hit = firstAttempts(s).find((a) => a.transcript.trim() && same(a.question.text, text));
    if (hit) return hit;
  }
  return null;
}

/**
 * 아침에 답할 질문 셋. 나올 가능성이 높은 것부터:
 * 1) 이 회사에서 실제로 나온 질문: 앞 전형에서 내가 받은 질문(아쉬웠던 것 먼저), 출처가 있는 기출, 내가 적어 둔 질문, 다른 지원자가 받은 질문
 * 2) 내 자소서에서 나올 질문
 * 3) 전날 밤 연습에서 가장 아쉬웠던 질문, 그다음 점수가 낮았던 순서
 * 그래도 모자라면 1분 자기소개와 지원 동기. 같은 질문은 한 번만.
 */
export function morningQuestions(goal: Goal, sessions: InterviewSession[], opts: { peers?: PeerRoundStat[]; now?: Date } = {}): MorningQuestion[] {
  const now = opts.now ?? new Date();
  const today = localDay(now);
  // 전날 밤 연습 (사흘 안에 한 것). 오늘 아침에 한 것도 같은 연습으로 본다
  const eveSession = latestRehearsal(sessions, goal.id, now);
  const picked: Omit<MorningQuestion, 'id' | 'last'>[] = [];
  const add = (q: Omit<MorningQuestion, 'id' | 'last' | 'timeLimitSec' | 'hint'> & { hint?: string; timeLimitSec?: number }) => {
    if (!q.text.trim() || picked.some((p) => same(p.text, q.text) || norm(p.text) === norm(q.text))) return;
    picked.push({ hint: '', timeLimitSec: 90, ...q, text: q.text.trim() });
  };

  // 1) 실제로 나온 질문
  const debriefQs = (goal.debriefs ?? [])
    .filter((d) => d.date < today)
    .flatMap((d) => d.questions.map((q) => ({ ...q, round: d.round })))
    .sort((a, b) => Number(b.felt === 'meh') - Number(a.felt === 'meh'));
  for (const q of debriefQs) add({ text: q.text, from: 'past', note: `${q.round}에서 받은 질문이에요` });
  const past = goal.research?.pastQuestions ?? [];
  for (const q of past.filter(hasRealSource)) add({ text: q.question, from: 'past', note: pastQuestionNote(q) });
  for (const q of past.filter(isUserPastQuestion)) add({ text: q.question, from: 'past', note: pastQuestionNote(q) });
  // 다른 지원자가 받은 질문: 다음 면접과 같은 전형을 먼저, 많이 받은 질문부터
  const peers = [...(opts.peers ?? [])].sort((a, b) => Number(b.round === goal.interviewRound) - Number(a.round === goal.interviewRound));
  for (const st of peers)
    for (const q of [...st.questions].sort((a, b) => b.count - a.count)) add({ text: q.text, from: 'peer', note: peerQuestionNote(st.round, st.people, q.count) });

  // 2) 내 자소서에서 나올 질문
  for (const f of goal.docFollowUps ?? []) add({ text: f.question, from: 'doc', note: '내 자소서에서 나올 질문이에요', hint: f.prepare });

  // 3) 전날 밤 가장 아쉬웠던 질문, 그다음 점수가 낮았던 순서
  if (eveSession) {
    const worst = pickRetryAnswer(eveSession);
    const rest = firstAttempts(eveSession)
      .filter((a) => a !== worst && a.transcript.trim())
      .sort((a, b) => (weakestScore(a) ?? 101) - (weakestScore(b) ?? 101));
    if (worst) add({ text: worst.question.text, from: 'eve', note: '어젯밤 가장 아쉬웠던 질문이에요' });
    for (const a of rest) add({ text: a.question.text, from: 'eve', note: '어젯밤 연습한 질문이에요' });
  }

  // 모자라면 꼭 나오는 두 질문
  add({ text: ANSWER_KIND.intro60.question, from: 'basic', note: null, timeLimitSec: 60 });
  add({ text: ANSWER_KIND.motivation.question, from: 'basic', note: null });

  return picked.slice(0, MORNING_QUESTION_COUNT).map((q, i) => ({ ...q, id: `m${i + 1}`, last: lastAnswerFor(q.text, eveSession, sessions, goal.id) }));
}

/** 아침에 한 답 하나 (녹음이나 글). 말로 답했으면 길이와 받아쓴 말 */
export interface MorningAnswer {
  text: string;
  typed: boolean;
  durationSec: number;
}

/** 받아쓴 말에서 센 말버릇 수 */
export const morningFillers = (text: string) => detectFillers(text).reduce((s, f) => s + f.count, 0);

/**
 * 답 하나를 마치고 들려줄 한 줄. 긴장을 낮추는 게 목적이라 나빠진 것은 말하지 않고, 잰 것만 쓴다.
 * 전날 밤 답이 있으면 그것과 견주고, 없으면 해 본 것 자체를 짚는다.
 */
export function morningLine(now: MorningAnswer, last: AnswerRecord | null): string {
  const said = now.text.trim();
  if (!said) return '괜찮아요. 머릿속으로 한 번 떠올린 것만으로도 충분해요.';
  if (now.typed) return last ? '어젯밤 답을 한 번 더 떠올렸어요. 면접장에서는 이대로 말하면 돼요.' : '한 번 적어 둔 덕분에 면접장에서 더 쉽게 떠오를 거예요.';
  const sec = Math.round(now.durationSec);
  if (!last || last.typed) return `${sec}초 동안 소리 내 말해 봤어요. 입이 풀렸어요.`;
  const before = Math.round(last.metrics.durationSec);
  const over = last.metrics.timeStatus === 'over';
  if (fillersCount(last) && last.metrics.fillerTotal >= 2) {
    const n = morningFillers(now.text);
    if (n < last.metrics.fillerTotal) return `말버릇이 어젯밤 ${last.metrics.fillerTotal}번에서 ${n}번으로 줄었어요.`;
  }
  if (before - sec >= 5 && (over || sec >= 20)) return `어젯밤보다 ${before - sec}초 짧게, 더 깔끔하게 끝냈어요.`;
  if (sec - before >= 10 && sec <= last.metrics.timeLimitSec) return '어젯밤보다 더 자세히 말했어요. 시간 안에 잘 끝냈어요.';
  return '어젯밤처럼 차분하게 말했어요. 이 느낌 그대로 가면 돼요.';
}

/**
 * 시작할 때 들려줄 "이만큼 준비했어요" 몇 줄. 이번 지원에서 실제로 한 일만 센다.
 * 끝낸 과제, 전날 밤 연습과 그때 나아진 것, 이 회사로 답해 본 질문 수, 이 회사에 맞춘 서류, 적어 둔 앞 전형 질문.
 */
export function morningPrep(goal: Goal, sessions: InterviewSession[], quests: Quest[], now = new Date()): string[] {
  const out: string[] = [];
  const done = quests.filter((q) => q.goalId === goal.id && q.status === 'done').length;
  if (done) out.push(`이번 지원에서 과제 ${done}개를 끝냈어요`);
  const eve = latestRehearsal(sessions, goal.id, now);
  if (eve?.rehearsal?.step === 'done') {
    const id = eve.rehearsal.retryQuestionId;
    const tries = eve.answers.filter((a) => a.questionId === id);
    const better = tries.length >= 2 ? retryChanges(tries[0], tries[tries.length - 1]).find((c) => c.better) : undefined;
    out.push(better ? `어젯밤 다시 답할 때 ${better.text}` : '어젯밤 30분 연습을 끝까지 했어요');
  }
  const answered = sessions.filter((s) => s.goalId === goal.id).reduce((n, s) => n + firstAttempts(s).filter((a) => a.transcript.trim()).length, 0);
  if (answered) out.push(`${goal.company} 질문에 ${answered}번 답해 봤어요`);
  if (goal.tailored?.length || goal.formRewrite || goal.fit) out.push(`${goal.company}에 맞춰 서류를 다듬어 뒀어요`);
  const received = (goal.debriefs ?? []).reduce((n, d) => n + d.questions.length, 0);
  if (received) out.push(`앞 전형에서 받은 질문 ${received}개를 적어 뒀어요`);
  return out.slice(0, 3);
}

/** 연습을 열 때 읽어 줄 첫 말 */
export function morningOpening(goal: Goal, prep: string[]): string {
  const head = `오늘 ${goal.company} 면접이에요.`;
  if (!prep.length) return `${head} 질문 세 개만 소리 내 답해 보고 가요.`;
  return `${head} 이만큼 준비했어요. ${prep.map((p) => `${p}.`).join(' ')} 이제 질문 세 개만 소리 내 답해 봐요.`;
}

/** 마지막 30초: 내 이야기 하나와 역질문 하나. 전날 핵심 카드에서 가져온다 */
export function morningClosing(goal: Goal, cards: Experience[], sessions: InterviewSession[], weakness: WeaknessMap): { strength: string; reverse: string; speech: string } {
  const eve = buildEveCard(goal, cards, sessions, weakness);
  const story = eve.stories[0];
  const trait = eve.traits[0];
  const strength = story
    ? `가장 자신 있는 이야기는 "${story.title}"이에요.${trait ? ` ${withJosa(goal.company, '이', '가')} 찾는 ${withJosa(trait, '과', '와')} 이어 말해 보세요.` : ''}`
    : '어젯밤까지 준비한 그대로 말하면 돼요.';
  const reverse = eve.reverse[0] ?? goal.reverseQuestions?.[0]?.question ?? '입사하면 처음 석 달 동안 어떤 일을 맡게 되나요?';
  return { strength, reverse, speech: `마지막으로 기억할 두 가지예요. ${strength} 그리고 궁금한 점을 물으면 이렇게 물어봐요. ${reverse} 잘 다녀와요.` };
}
