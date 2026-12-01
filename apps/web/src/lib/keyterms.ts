import type { InterviewTarget, Profile } from '@cc/core';

/** 받아쓰기 서버에 넘기는 낱말 수 (서버는 30개까지 받는다) */
export const KEYTERM_MAX = 30;

/**
 * 받아쓰기가 잘 알아듣게 넘길 낱말: 회사 이름, 직무, 내 서류에 나온 기술과 경험 이름(기관, 제목).
 * 사람 이름이나 긴 문장은 넣지 않는다. 겹치면 하나만
 */
export function answerKeyterms(target: Pick<InterviewTarget, 'company' | 'role'>, profile: Pick<Profile, 'skills' | 'experiences'> | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (t: string | undefined) => {
    const v = (t ?? '').replace(/\s+/g, ' ').trim();
    if (!v || v.length > 40 || seen.has(v.toLowerCase())) return;
    seen.add(v.toLowerCase());
    out.push(v);
  };
  add(target.company);
  add(target.role);
  for (const s of profile?.skills ?? []) add(s);
  for (const e of profile?.experiences ?? []) {
    add(e.org);
    add(e.title);
  }
  return out.slice(0, KEYTERM_MAX);
}
