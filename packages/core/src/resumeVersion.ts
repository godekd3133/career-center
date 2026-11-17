import type { Profile } from './types.ts';
import type { Goal } from './journey.ts';
import { buildResume, defaultResumeInfo, resumeExperiences, resumeSectionOrder, type ResumeDoc, type ResumeInfo, type ResumeTemplateId } from './resume.ts';

/**
 * 회사마다 낸 이력서(경력기술서) 버전.
 * - 회사(목표)마다 "고치는 중" 하나를 두고, 순서와 템플릿을 그 회사에만 바꾼다
 * - PDF나 Word로 받거나 지원했다고 표시하면, 그 순간의 내용을 그대로 얼려 남긴다 (사용자가 따로 저장하지 않아도 된다)
 * - 남긴 버전은 다시 열어 보고, 다른 회사용으로 복제할 수 있다
 * 내용은 내가 적은 경험 카드에서만 오고, 사진은 무거워서 버전에 넣지 않는다.
 */

/** 이력서 모양: 템플릿, 색, 섹션 순서, 넣을 경험과 그 순서 */
export interface ResumeLayout {
  template: ResumeTemplateId;
  accent: string;
  sections: ResumeInfo['sections'];
  /** 넣을 경험 카드 id, 보여 줄 순서대로 */
  experienceIds: string[];
  /** 성과 숫자가 있는 줄을 앞으로 */
  leadNumbers: boolean;
}

export type ResumeVersionHow = 'pdf' | 'word' | 'applied';

export interface ResumeVersion extends ResumeLayout {
  id: string;
  /** 어느 목표(회사)에 낸 것인지 */
  goalId: string;
  company: string;
  role: string;
  /** 이 회사용으로 고치는 중 (회사마다 하나). 얼린 내용(doc)이 없다 */
  draft?: boolean;
  /** 남긴 순간의 내용 (사진 뺌) */
  doc?: ResumeDoc;
  /** 마지막으로 어떻게 남겼는지 */
  how?: ResumeVersionHow;
  savedAt: string;
  /** 지원했다고 표시한 때. 있으면 "이 회사에 낸 버전" */
  submittedAt?: string;
}

const MAX_VERSIONS = 60;
export const draftId = (goalId: string) => `draft-${goalId}`;

/** 저장된 이력서 정보. 없으면 기본값, 예전 값이면 빠진 섹션을 채운다 */
export function currentResumeInfo(p: Profile): ResumeInfo {
  const base = p.resumeInfo ?? defaultResumeInfo(p);
  return { ...base, sections: resumeSectionOrder(base) };
}

/** 공통 이력서(회사를 고르지 않은 것)의 모양 */
export function commonLayout(p: Profile, info: ResumeInfo = currentResumeInfo(p)): ResumeLayout {
  return { template: info.template, accent: info.accent, sections: info.sections, experienceIds: resumeExperiences(p).map((e) => e.id), leadNumbers: !!info.leadNumbers };
}

export function goalDraft(list: ResumeVersion[] | undefined, goalId: string): ResumeVersion | undefined {
  return (list ?? []).find((v) => v.draft && v.goalId === goalId);
}

/** 이 회사에 쓸 모양. 고치는 중이 있으면 그것, 없으면 공통 이력서 */
export function layoutFor(p: Profile, goalId?: string): ResumeLayout {
  const d = goalId ? goalDraft(p.resumeVersions, goalId) : undefined;
  if (!d) return commonLayout(p);
  return pickLayout(d);
}

function pickLayout(v: ResumeLayout): ResumeLayout {
  return { template: v.template, accent: v.accent, sections: resumeSectionOrder(v), experienceIds: [...v.experienceIds], leadNumbers: !!v.leadNumbers };
}

/** 모양대로 채운 이력서 내용. 버전에 넣을 때는 사진을 뺀다 */
export function docForLayout(p: Profile, layout: ResumeLayout, info: ResumeInfo = currentResumeInfo(p)): ResumeDoc {
  return buildResume(p, { ...info, template: layout.template, accent: layout.accent, sections: layout.sections, leadNumbers: layout.leadNumbers }, { experienceIds: layout.experienceIds });
}

const withoutPhoto = (doc: ResumeDoc): ResumeDoc => {
  const { photo: _photo, ...rest } = doc;
  return rest;
};

/** 이 회사용 고치는 중을 새 모양으로 바꾼다 (없으면 만든다) */
export function upsertDraft(list: ResumeVersion[] | undefined, goal: Pick<Goal, 'id' | 'company' | 'role'>, layout: ResumeLayout, at: string): ResumeVersion[] {
  const draft: ResumeVersion = { id: draftId(goal.id), goalId: goal.id, company: goal.company, role: goal.role, draft: true, savedAt: at, ...pickLayout(layout) };
  const rest = (list ?? []).filter((v) => v.id !== draft.id);
  return [draft, ...rest];
}

/** 이 회사용 고치는 중을 지우고 공통 이력서로 돌아간다 */
export function dropDraft(list: ResumeVersion[] | undefined, goalId: string): ResumeVersion[] {
  return (list ?? []).filter((v) => v.id !== draftId(goalId));
}

/** 이 회사에 남긴 버전 (고치는 중은 빼고), 최근 것부터 */
export function versionsOf(list: ResumeVersion[] | undefined, goalId?: string): ResumeVersion[] {
  return (list ?? []).filter((v) => !v.draft && v.doc && (goalId === undefined || v.goalId === goalId)).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

const sameContent = (a: ResumeVersion, doc: ResumeDoc, layout: ResumeLayout) => a.template === layout.template && a.accent === layout.accent && JSON.stringify(a.doc) === JSON.stringify(doc);

/**
 * 지금 모양을 이 회사 버전으로 얼려 남긴다. 바로 전 버전과 내용이 같으면 새로 만들지 않고 그 버전의 날짜만 고친다
 * (PDF를 두 번 받아도 버전이 두 개 생기지 않게).
 */
export function recordVersion(
  list: ResumeVersion[] | undefined,
  args: { p: Profile; goal: Pick<Goal, 'id' | 'company' | 'role'>; layout: ResumeLayout; how: ResumeVersionHow; at: string; id: string; info?: ResumeInfo },
): { list: ResumeVersion[]; version: ResumeVersion; created: boolean } {
  const { p, goal, layout, how, at, id } = args;
  const doc = withoutPhoto(docForLayout(p, layout, args.info));
  const all = list ?? [];
  const last = versionsOf(all, goal.id)[0];
  const submittedAt = how === 'applied' ? at : undefined;
  if (last && sameContent(last, doc, layout)) {
    const version: ResumeVersion = { ...last, how: how === 'applied' ? (last.how ?? how) : how, savedAt: at, submittedAt: last.submittedAt ?? submittedAt, company: goal.company, role: goal.role };
    return { list: all.map((v) => (v.id === last.id ? version : v)), version, created: false };
  }
  const version: ResumeVersion = { id, goalId: goal.id, company: goal.company, role: goal.role, ...pickLayout(layout), doc, how, savedAt: at, ...(submittedAt ? { submittedAt } : {}) };
  return { list: trim([version, ...all]), version, created: true };
}

/** 오래된 버전부터 정리한다. 지원한 버전과 고치는 중은 남긴다 */
function trim(list: ResumeVersion[]): ResumeVersion[] {
  if (list.length <= MAX_VERSIONS) return list;
  const keep = new Set(list.filter((v) => v.draft || v.submittedAt).map((v) => v.id));
  const loose = list.filter((v) => !keep.has(v.id)).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const room = Math.max(0, MAX_VERSIONS - keep.size);
  loose.slice(0, room).forEach((v) => keep.add(v.id));
  return list.filter((v) => keep.has(v.id));
}

/**
 * 지원했다고 표시할 때 부른다. 이 회사로 받은 버전이 있으면 가장 최근 것을 "낸 버전"으로 표시하고,
 * 없으면 지금 이 회사에 쓸 모양(고치는 중, 없으면 공통 이력서)을 얼려 남긴다. 넣을 내용이 하나도 없으면 그대로 둔다.
 */
export function withAppliedVersion(p: Profile, goal: Pick<Goal, 'id' | 'company' | 'role'>, at: string, id: string): Profile {
  const list = p.resumeVersions ?? [];
  const last = versionsOf(list, goal.id)[0];
  if (last) {
    if (last.submittedAt) return p;
    return { ...p, resumeVersions: list.map((v) => (v.id === last.id ? { ...v, submittedAt: at } : v)), updatedAt: at };
  }
  const layout = layoutFor(p, goal.id);
  if (!docForLayout(p, layout).sections.length) return p;
  const r = recordVersion(list, { p, goal, layout, how: 'applied', at, id });
  return { ...p, resumeVersions: r.list, updatedAt: at };
}

/** 남긴 버전을 다른 회사용 고치는 중으로 복제한다. 그 회사에 고치는 중이 있으면 바꾼다 */
export function copyVersionTo(list: ResumeVersion[] | undefined, from: ResumeLayout, goal: Pick<Goal, 'id' | 'company' | 'role'>, at: string): ResumeVersion[] {
  return upsertDraft(list, goal, from, at);
}

/** "토스에 낸 버전", "토스용 PDF", "토스용으로 고치는 중" */
export function versionTitle(v: Pick<ResumeVersion, 'company' | 'draft' | 'submittedAt' | 'how'>): string {
  const co = v.company.trim() || '이 회사';
  if (v.draft) return `${co}용으로 고치는 중`;
  if (v.submittedAt) return `${co}에 낸 버전`;
  return `${co}용 ${v.how === 'word' ? 'Word' : 'PDF'}`;
}

/** 버전에 들어간 경험 제목, 순서대로 */
export function versionExperienceTitles(v: Pick<ResumeVersion, 'doc'>): string[] {
  return (v.doc?.sections ?? []).filter((s) => s.key === 'experience' && s.kind === 'entries').flatMap((s) => (s.kind === 'entries' ? s.entries.map((e) => e.title) : []));
}
