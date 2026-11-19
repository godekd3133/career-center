import type { RepoRef, TreeEntry } from '@cc/core';

/**
 * 공개 GitHub 저장소를 앱에서 바로 읽는다. 서버를 거치지 않아서 GitHub 요청 한도(한 시간 60번)를 사용자마다 따로 쓰고,
 * 서버로는 사용자가 고른 파일만 간다. 비공개 저장소는 읽지 않는다 (토큰을 받지 않는다)
 */

const API = 'https://api.github.com';

async function gh<T>(path: string, signal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(API + path, { headers: { Accept: 'application/vnd.github+json' }, signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new Error('GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  if (r.status === 404) throw new Error('저장소를 찾지 못했어요. 주소가 맞는지, 공개 저장소인지 확인해 주세요.');
  if (r.status === 403 || r.status === 429) throw new Error('GitHub가 잠시 요청을 막았어요. 한 시간쯤 뒤에 다시 해 주세요.');
  if (!r.ok) throw new Error(`GitHub에서 목록을 받지 못했어요 (${r.status}).`);
  return (await r.json()) as T;
}

const seg = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export interface RepoTree {
  fullName: string;
  branch: string;
  tree: TreeEntry[];
  /** 저장소가 너무 커서 GitHub가 목록을 다 주지 않았는지 */
  truncated: boolean;
}

/** 저장소 정보와 전체 파일 목록 */
export async function loadRepo(ref: RepoRef, signal?: AbortSignal): Promise<RepoTree> {
  const info = await gh<{ full_name: string; default_branch: string }>(`/repos/${seg(ref.owner)}/${seg(ref.repo)}`, signal);
  const branch = ref.branch ?? info.default_branch;
  const t = await gh<{ tree: TreeEntry[]; truncated: boolean }>(`/repos/${seg(ref.owner)}/${seg(ref.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`, signal);
  return { fullName: info.full_name, branch, tree: t.tree ?? [], truncated: !!t.truncated };
}

/**
 * 이 아이디의 최근 커밋이 닿은 파일과 더한 줄 수. 팀 저장소에서 내가 짠 파일을 고르려고 쓴다.
 * 요청 한도를 아끼려고 최근 커밋 12개까지만 본다. 커밋이 없으면 빈 객체
 */
export async function touchedBy(ref: RepoRef, branch: string, login: string, signal?: AbortSignal): Promise<Record<string, number>> {
  const base = `/repos/${seg(ref.owner)}/${seg(ref.repo)}`;
  const commits = await gh<{ sha: string }[]>(`${base}/commits?author=${encodeURIComponent(login)}&sha=${encodeURIComponent(branch)}&per_page=30`, signal);
  const touched: Record<string, number> = {};
  const shas = commits.slice(0, 12).map((c) => c.sha);
  for (let i = 0; i < shas.length; i += 4) {
    const batch = await Promise.all(shas.slice(i, i + 4).map((sha) => gh<{ files?: { filename: string; additions: number }[] }>(`${base}/commits/${sha}`, signal)));
    for (const c of batch) for (const f of c.files ?? []) touched[f.filename] = (touched[f.filename] ?? 0) + (f.additions ?? 0);
  }
  return touched;
}

/** 파일 하나의 내용 (raw 주소는 API 요청 한도를 쓰지 않는다) */
export async function loadFile(ref: RepoRef, branch: string, path: string, signal?: AbortSignal): Promise<string> {
  const r = await fetch(`https://raw.githubusercontent.com/${seg(ref.owner)}/${seg(ref.repo)}/${seg(branch)}/${seg(path)}`, { signal });
  if (!r.ok) throw new Error(`${path.split('/').pop()} 파일을 받지 못했어요 (${r.status}).`);
  return r.text();
}
