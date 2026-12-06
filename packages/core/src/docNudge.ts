import { localDay } from './date.ts';
import { pickBy, type NotifyCopy } from './notifyCopy.ts';
import { goalDraft, versionsOf } from './resumeVersion.ts';
import type { Goal, Quest, ReminderPlan, ResumeBlank } from './journey.ts';
import type { InterviewSession, Profile } from './types.ts';

/**
 * 서류를 보고 앱이 먼저 챙기는 것. 사용자가 버튼을 누르지 않아도 알림함과 앱 밖 알림으로 온다.
 * - 이 회사 자소서를 다 쓰고 하루가 지나도 이 회사 연습을 안 했으면, 다음 날 저녁 "이 서류로 면접 연습하기"
 * - 서류 마감 전날 알림은 빠진 서류(회사용 이력서, 자소서)를 말하고 그 화면으로 보낸다
 * - 면접 전날 알림은 자소서로 아직 연습하지 않았으면 자소서 예상 질문으로 보낸다
 * - 공고에 적힌 기술이나 학력 조건이 표준 이력서에서 비어 있으면, 그 칸을 채우는 과제를 제안한다
 * 모두 저장된 기록으로만 셈해서 AI 없이 동작한다. 내 경험을 지어서 채우지 않고, 채울지는 사용자가 고른다.
 */

/** 이 회사 자소서를 모든 문항 다 썼는지, 남은 문항 수 */
export function letterState(goal: Pick<Goal, 'formRewrite'>): { state: 'none' | 'partial' | 'done'; left: number } {
  const items = goal.formRewrite?.items ?? [];
  const written = items.filter((it) => it.text.trim()).length;
  if (!written) return { state: 'none', left: items.length };
  return written === items.length ? { state: 'done', left: 0 } : { state: 'partial', left: items.length - written };
}

/** 이 회사용 이력서를 만들었는지 (남긴 버전이나 고치는 중) */
export function hasGoalResume(goal: Pick<Goal, 'id'>, profile: Pick<Profile, 'resumeVersions'>): boolean {
  return versionsOf(profile.resumeVersions, goal.id).length > 0 || !!goalDraft(profile.resumeVersions, goal.id);
}

/** 이 시각 뒤로 이 회사 면접 연습에서 한 문항이라도 답했는지 */
export function practicedSince(goal: Pick<Goal, 'id'>, sessions: InterviewSession[], since: string): boolean {
  return sessions.some((s) => s.goalId === goal.id && s.answers.length > 0 && s.createdAt >= since);
}

/** 자소서를 다 썼는데 그 뒤로 이 회사 연습을 안 했으면 자소서를 마지막으로 고친 때, 아니면 null */
function unpracticedLetterAt(goal: Goal, sessions: InterviewSession[]): string | null {
  const doc = goal.formRewrite;
  if (!doc || letterState(goal).state !== 'done') return null;
  return practicedSince(goal, sessions, doc.updatedAt) ? null : doc.updatedAt;
}

const LETTER_PRACTICE: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `${co} 자소서로 면접 연습해요`, body: '쓴 내용에서 나올 질문부터 물어볼게요. 한 문항만 답해도 돼요.' }),
  (co) => ({ title: `${co} 자소서, 말로도 해 볼까요?`, body: '글로 쓴 이야기를 소리 내어 해 보면 면접에서 덜 막혀요.' }),
  (co) => ({ title: `${co} 자소서에서 나올 질문, 미리 답해 봐요`, body: '어제 쓴 자소서를 읽고 물어볼게요. 3분이면 돼요.' }),
];
const EVE_LETTER: ((co: string) => NotifyCopy)[] = [
  (co) => ({ title: `내일 ${co} 면접이에요`, body: '자소서에서 나올 질문 하나만 답해 보고 푹 자요.' }),
  (co) => ({ title: `${co} 면접, 드디어 내일이에요`, body: '면접관은 자소서를 보고 물어요. 한 문항만 소리 내어 답해 봐요.' }),
];

/** 마감 전날 알림 문구: 빠진 서류를 말하고 그 화면으로. 다 있으면 null (원래 문구 그대로) */
export function missingDocCopy(goal: Goal, profile: Pick<Profile, 'resumeVersions'>, seed: string): (NotifyCopy & { url: string }) | null {
  const resume = hasGoalResume(goal, profile);
  const letter = letterState(goal);
  if (resume && letter.state === 'done') return null;
  const title = pickBy([`내일 ${goal.company} 서류 마감이에요`, `${goal.company} 서류, 내일까지예요`], seed);
  const letterLine = letter.state === 'partial' ? `자소서 ${letter.left}문항이 남았어요` : '자소서를 아직 안 썼어요';
  if (!resume && letter.state !== 'done') return { title, body: `이 회사용 이력서를 아직 안 만들었고, ${letterLine}. 오늘 밤에 같이 맞춰 봐요.`, url: `/#/goal/${goal.id}` };
  if (!resume) return { title, body: '자소서는 다 썼어요. 이력서만 이 회사에 맞추면 돼요.', url: `/#/me/resume/${goal.id}` };
  return { title, body: `이력서는 준비됐어요. ${letterLine}. 오늘 밤에 끝내 둬요.`, url: `/#/goal/${goal.id}/form` };
}

/** 자소서를 다 쓴 다음 날 저녁 8시. 자소서를 고치면 다시 그 다음 날로 */
function dayAfter8pm(iso: string): Date {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 20, 0);
}

/**
 * 계산한 예약 알림에 서류를 보고 챙기는 알림을 더하고 바꾼다.
 * 알림을 만드는 곳(planReminders)은 그대로 두고, 알림함과 앱 밖 알림에 넘기기 전에 한 번 거친다.
 */
export function withDocNudges(base: ReminderPlan[], goals: Goal[], sessions: InterviewSession[], profile: Pick<Profile, 'resumeVersions'>, now = new Date()): ReminderPlan[] {
  const byId = new Map(goals.map((g) => [g.id, g]));
  const goalOf = (id: string, prefix: string) => (id.startsWith(prefix) ? byId.get(id.slice(prefix.length)) : undefined);
  const out = base.map((r) => {
    const doc1 = goalOf(r.id, 'doc1-');
    if (doc1) {
      const copy = missingDocCopy(doc1, profile, r.id);
      return copy ? { ...r, ...copy } : r;
    }
    const eve = goalOf(r.id, 'eve-');
    if (eve && unpracticedLetterAt(eve, sessions)) return { ...r, ...pickBy(EVE_LETTER, r.id)(eve.company), url: `/#/goal/${eve.id}/practice/doc` };
    return r;
  });
  const today = localDay(now);
  for (const g of goals) {
    if (g.archivedAt || g.application?.result === 'fail' || (g.interviewDate && g.interviewDate < today)) continue;
    const letterAt = unpracticedLetterAt(g, sessions);
    if (!letterAt) continue;
    const at = dayAfter8pm(letterAt);
    if (at.getTime() <= now.getTime()) continue;
    // 같은 날 이 회사 마감이나 면접 전날 알림이 오면 그 알림이 대신 챙긴다
    const day = localDay(at);
    if (out.some((r) => (r.id === `doc1-${g.id}` || r.id === `eve-${g.id}`) && localDay(new Date(r.at)) === day)) continue;
    const id = `letter-practice-${g.id}`;
    out.push({ id, at: at.toISOString(), ...pickBy(LETTER_PRACTICE, id)(g.company), url: `/#/goal/${g.id}/practice/doc` });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

// ───────── 표준 이력서 빈칸 과제 ─────────

const norm = (s: string) => s.replace(/[\s.\-_/]+/g, '').toLowerCase();

/** 공고에 적힌 기술 중 표준 이력서(기술 칸과 경험 카드)에 없는 것 */
export function missingPostingSkills(goal: Pick<Goal, 'posting'>, profile: Pick<Profile, 'skills' | 'experiences'>): string[] {
  const mine = new Set([...profile.skills, ...profile.experiences.flatMap((e) => e.skills)].map(norm));
  return (goal.posting?.skills ?? []).filter((s) => s.trim() && !mine.has(norm(s)));
}

/** 공고 원문에서 학력 조건이 적힌 줄. 없으면 null */
export function educationLine(postingText: string): string | null {
  const line = postingText.split('\n').map((l) => l.trim()).find((l) => /학력|학사|석사|박사|졸업|전공/.test(l));
  return line ? line.replace(/^[-•·*\s]+/, '').slice(0, 80) : null;
}

const educationFilled = (p: Pick<Profile, 'resumeInfo'>) => !!p.resumeInfo?.education.some((e) => e.school.trim());

/** 빈칸이 채워졌는지. 기술은 공고 기술 하나라도 넣으면 채운 것으로 본다 */
export function resumeBlankFilled(blank: ResumeBlank, goal: Pick<Goal, 'posting'>, profile: Pick<Profile, 'skills' | 'experiences' | 'resumeInfo'>): boolean {
  if (blank === 'education') return educationFilled(profile);
  const asked = goal.posting?.skills ?? [];
  return missingPostingSkills(goal, profile).length < asked.length;
}

/** 빈칸마다 채우러 가는 곳 */
export const RESUME_BLANK_HREF: Record<ResumeBlank, { href: string; label: string }> = {
  skills: { href: '#/me/profile', label: '기술 칸 채우기' },
  education: { href: '#/me/resume', label: '학력 넣기' },
};

export type ResumeBlankQuest = Omit<Quest, 'id' | 'goalId' | 'status' | 'createdAt'> & { resumeBlank: ResumeBlank };

/**
 * 공고 요건과 이어진 표준 이력서 빈칸을 채우는 과제. 이미 담았거나 넘긴 빈칸은 다시 제안하지 않는다.
 * 기술은 써 본 것만 넣도록 말하고, 앱이 대신 채우지 않는다
 */
export function resumeBlankQuests(goal: Goal, profile: Pick<Profile, 'skills' | 'experiences' | 'resumeInfo'>, quests: Pick<Quest, 'goalId' | 'resumeBlank'>[]): ResumeBlankQuest[] {
  const taken = new Set(quests.filter((q) => q.goalId === goal.id && q.resumeBlank).map((q) => q.resumeBlank));
  const out: ResumeBlankQuest[] = [];
  const base = { tier: 'recommended', category: 'study', round: '서류', effort: '5분' } as const;
  const asked = goal.posting?.skills ?? [];
  const skills = missingPostingSkills(goal, profile);
  // 공고 기술이 모두 비어 있을 때만 (하나라도 있으면 기술 칸은 이어진 것으로 본다)
  if (!taken.has('skills') && skills.length && skills.length === asked.length) {
    const names = skills.slice(0, 3).join(', ') + (skills.length > 3 ? ` 외 ${skills.length - 3}개` : '');
    out.push({ ...base, links: [], resumeBlank: 'skills', title: '이력서 기술 칸 채우기', target: names, why: `이력서 기술 칸에 공고 기술이 아직 없어요. ${names} 중 써 본 것이 있으면 넣어 두세요.`, doneWhen: '써 본 기술을 기술 칸에 넣기', sourceQuote: null });
  }
  const line = educationLine(goal.postingText);
  if (!taken.has('education') && line && !educationFilled(profile)) {
    out.push({ ...base, links: [], resumeBlank: 'education', title: '이력서 학력 칸 채우기', target: '학력', why: '공고에 학력 조건이 있어요. 학교와 전공을 넣어 두면 회사용 이력서에 바로 들어가요.', doneWhen: '학력에 학교 넣기', sourceQuote: line });
  }
  return out;
}
