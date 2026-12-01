import { z } from 'zod';
import type { AnswerFeedback } from '@cc/core';

/**
 * 답 평가 설명 글의 딱딱한 말("근거", "증거", "추정") 고치기 (ui-copy-style).
 * 낱말만 바꾸면 "데이터를 이유로 팀을 설득해"처럼 문장이 어색해져서, 걸린 문장만 모아 AI에게 한 번 더 고쳐 달라고 한다.
 * 점수와 판정은 다시 묻지 않는다 (같은 답의 점수가 흔들리지 않게).
 */

/** 화면에 띄우지 않는 말 */
export const BANNED_TALK = /근거|증거|추정/;

/** 따옴표 안(지원자가 한 말 그대로)은 빼고 본다 */
const outsideQuotes = (s: string) => s.replace(/["“][^"“”]*["”]|['‘][^'‘’]*['’]/g, '');

export const hasBannedTalk = (s: unknown): boolean => typeof s === 'string' && BANNED_TALK.test(outsideQuotes(s));

/** 고칠 칸: 경로와 글. 지원자 말을 옮긴 칸(original, answerSays, improvedAnswer, cut)은 보지 않는다 */
type Slot = { get: (f: AnswerFeedback) => string | null | undefined; set: (f: AnswerFeedback, v: string) => void };

function slots(f: AnswerFeedback): Slot[] {
  const out: Slot[] = [
    { get: (x) => x.summary, set: (x, v) => (x.summary = v) },
    { get: (x) => x.structure?.comment, set: (x, v) => (x.structure.comment = v) },
    { get: (x) => x.spokenStyle?.comment, set: (x, v) => (x.spokenStyle.comment = v) },
    { get: (x) => x.interviewerNote?.impression, set: (x, v) => (x.interviewerNote.impression = v) },
    { get: (x) => x.interviewerNote?.liked, set: (x, v) => (x.interviewerNote.liked = v) },
    { get: (x) => x.interviewerNote?.concern, set: (x, v) => (x.interviewerNote.concern = v) },
    { get: (x) => x.followUpQuestion, set: (x, v) => (x.followUpQuestion = v) },
  ];
  (f.traitFit ?? []).forEach((_, i) => out.push({ get: (x) => x.traitFit[i]?.comment, set: (x, v) => (x.traitFit[i].comment = v) }));
  (f.strengths ?? []).forEach((_, i) => out.push({ get: (x) => x.strengths[i], set: (x, v) => (x.strengths[i] = v) }));
  (f.improvements ?? []).forEach((_, i) => out.push({ get: (x) => x.improvements[i], set: (x, v) => (x.improvements[i] = v) }));
  (f.consistencyIssues ?? []).forEach((_, i) => out.push({ get: (x) => x.consistencyIssues[i]?.risk, set: (x, v) => (x.consistencyIssues[i].risk = v) }));
  (f.awkwardExpressions ?? []).forEach((_, i) => out.push({ get: (x) => x.awkwardExpressions[i]?.reason, set: (x, v) => (x.awkwardExpressions[i].reason = v) }));
  return out;
}

/** 딱딱한 말이 든 설명 글 */
export function bannedTalkLines(f: AnswerFeedback): string[] {
  return slots(f)
    .map((s) => s.get(f))
    .filter((x): x is string => hasBannedTalk(x));
}

export const TalkRewrite = z.object({ lines: z.array(z.object({ i: z.number(), text: z.string() })) });
export type TalkRewrite = z.infer<typeof TalkRewrite>;

export function talkRewritePrompt(lines: string[]): string {
  return `아래는 모의면접 답 평가에서 지원자에게 보여 줄 문장들이에요. "근거", "증거", "추정"이라는 말이 딱딱하고 AI처럼 들려서 쓰지 않아요.
뜻과 지적 내용은 그대로 두고, 이 세 낱말만 쓰지 않게 문장을 자연스럽게 고쳐 주세요. 따옴표 안의 말(지원자가 한 말)은 한 글자도 바꾸지 마세요.

바꿔 쓸 말 예시:
- "판단 근거가 빠졌어요" → "무엇을 보고 그렇게 판단했는지가 빠졌어요"
- "근거로 든 숫자" → "이유로 든 숫자", "뒷받침하는 숫자"
- "성과를 증명할 증거" → "성과를 보여 줄 숫자나 장면"
- "추정이에요" → "짐작이에요", "확실하지 않아요"

[고칠 문장]
${lines.map((l, i) => `${i}. ${l}`).join('\n')}

i에는 위 번호를, text에는 고친 문장을 넣어 모든 문장을 돌려주세요. 해요체나 원래 말투를 그대로 따르세요.`;
}

/**
 * 딱딱한 말이 든 칸만 한 번 더 고쳐 받는다. 고친 글에도 남거나 너무 달라지면(길이가 반 넘게 줄거나 두 배 넘게 늘면) 원래 글을 둔다.
 * 다시 묻기가 실패해도 평가는 그대로 돌려준다
 */
export async function fixBannedTalk(fb: AnswerFeedback, rewrite: (prompt: string) => Promise<TalkRewrite>): Promise<AnswerFeedback> {
  const hit = slots(fb).filter((s) => hasBannedTalk(s.get(fb)));
  if (!hit.length) return fb;
  const lines = hit.map((s) => s.get(fb) as string);
  let got: TalkRewrite;
  try {
    got = await rewrite(talkRewritePrompt(lines));
  } catch (err) {
    console.error('평가 말투 다시 쓰기 실패', (err as Error).message);
    return fb;
  }
  const out: AnswerFeedback = structuredClone(fb);
  for (const { i, text } of got.lines ?? []) {
    const before = lines[i];
    const after = (text ?? '').trim();
    if (before == null || !after || hasBannedTalk(after)) continue;
    if (after.length < before.length * 0.5 || after.length > before.length * 2) continue;
    hit[i].set(out, after);
  }
  return out;
}
