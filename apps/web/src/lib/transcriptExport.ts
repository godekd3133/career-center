import type { InterviewSession } from '@cc/core';
import { skippedOf } from './api.ts';
import { saveFile, type SaveResult } from './download.ts';

/**
 * 면접 기록을 글(.txt)로: 질문, 내 답, 평가 한 줄 요약과 먼저 고칠 것. 다른 곳에 붙여 두고 다시 보거나 고쳐 쓸 때.
 * 녹음과 말하기 수치는 넣지 않는다
 */
export function sessionTranscriptText(s: InterviewSession): string {
  const day = new Date(s.createdAt).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  const lines: string[] = [`${s.target.company} ${s.target.role} 모의면접`, day, ''];
  if (s.summary?.headline) lines.push(`한 줄 정리: ${s.summary.headline}`, '');
  const asked = s.questions.filter((q) => s.answers.some((a) => a.questionId === q.id));
  asked.forEach((q, i) => {
    const attempts = s.answers.filter((a) => a.questionId === q.id);
    lines.push(`Q${i + 1}${q.id.includes('-f') ? ' (꼬리질문)' : ''}. ${q.text}`);
    attempts.forEach((a, k) => {
      const tag = attempts.length > 1 ? (k === 0 ? '첫 답' : `${k + 1}번째 답`) : '내 답';
      lines.push(`${tag}${a.typed ? ' (글)' : ''}: ${a.transcript.trim() || '(받아 적은 말 없음)'}`);
      const fb = a.feedbackDisputed ? undefined : a.feedback;
      if (fb && !skippedOf(fb)) {
        lines.push(`평가: ${fb.summary}`);
        if (fb.improvements[0]) lines.push(`먼저 고칠 것: ${fb.improvements[0]}`);
      }
    });
    lines.push('');
  });
  if (s.reverseTurn?.answer) lines.push('역질문', `내 질문: ${s.reverseTurn.question ?? ''}`, `면접관 답: ${s.reverseTurn.answer}`, '');
  if (s.summary?.topPriorities.length) {
    lines.push('다음에 고칠 것');
    s.summary.topPriorities.forEach((p) => lines.push(`- ${p}`));
  }
  return `${lines.join('\n').trim()}\n`;
}

/** 파일 이름에 쓸 수 없는 글자를 뺀다 */
const safeName = (t: string) => t.replace(/[\\/:*?"<>|\n\r]+/g, ' ').replace(/\s+/g, '-').slice(0, 60);

export function exportSessionTranscript(s: InterviewSession): Promise<SaveResult> {
  const day = new Date(s.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' }).replace(/\s/g, '');
  const blob = new Blob([sessionTranscriptText(s)], { type: 'text/plain;charset=utf-8' });
  return saveFile(blob, `${safeName(`${s.target.company}-${s.target.role}`)}-면접기록-${day}.txt`, { title: `${s.target.company} 면접 기록` });
}
