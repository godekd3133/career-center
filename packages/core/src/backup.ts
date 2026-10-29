/**
 * 전체 백업 파일 형식과 가져오기 검사.
 * 형식: { app, version, exportedAt, data: { profile, sessions, ... } }
 * 버전이 없는 옛 파일은 data만 바로 들어 있다.
 */

export const BACKUP_VERSION = 2;

export interface BackupFile {
  app: 'career-center';
  version: number;
  exportedAt: string;
  data: Record<string, unknown>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const listOfIds = (v: unknown) => Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string');

/** 항목 이름 → 사람에게 보여 줄 이름과 검사 */
export const BACKUP_FIELDS: Record<string, { label: string; valid: (v: unknown) => boolean }> = {
  profile: { label: '내 정보', valid: (v) => isObj(v) && typeof v.name === 'string' && Array.isArray(v.experiences) && listOfIds(v.experiences) },
  sessions: { label: '면접 기록', valid: (v) => listOfIds(v) && (v as Record<string, unknown>[]).every((s) => Array.isArray(s.answers) && Array.isArray(s.questions)) },
  settings: { label: '설정', valid: (v) => isObj(v) && typeof v.provider === 'string' },
  tests: { label: '검사 결과', valid: listOfIds },
  goals: { label: '목표', valid: (v) => listOfIds(v) && (v as Record<string, unknown>[]).every((g) => typeof g.company === 'string') },
  quests: { label: '준비 과제', valid: listOfIds },
  weakness: { label: '약점 지도', valid: isObj },
  avatar: { label: '햄스터 꾸미기', valid: (v) => isObj(v) && typeof v.look === 'string' },
  inbox: { label: '알림함', valid: listOfIds },
  savedJobs: { label: '저장한 공고', valid: listOfIds },
};

export function makeBackup(data: Record<string, unknown>, now = new Date()): BackupFile {
  return { app: 'career-center', version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

export interface ParsedBackup {
  /** 가져올 항목 (값이 비어 있는 항목은 뺀다) */
  entries: [string, unknown][];
  exportedAt: string | null;
}

/** 백업 파일 글을 읽어 검사한다. 하나라도 틀리면 어느 항목인지 담아 오류를 던진다 */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('백업 파일을 읽지 못했어요. 이 앱에서 받은 .json 파일인지 확인해 주세요.');
  }
  if (!isObj(raw)) throw new Error('백업 파일 형식이 아니에요.');
  let data: Record<string, unknown>;
  let exportedAt: string | null = null;
  if ('version' in raw || 'data' in raw) {
    if (typeof raw.version !== 'number' || !isObj(raw.data)) throw new Error('백업 파일 형식이 아니에요.');
    if (raw.version > BACKUP_VERSION) throw new Error('더 새 버전의 앱에서 만든 백업이에요. 앱을 새로 고친 뒤 다시 해 주세요.');
    data = raw.data;
    exportedAt = typeof raw.exportedAt === 'string' ? raw.exportedAt : null;
  } else {
    data = raw;
  }
  const entries: [string, unknown][] = [];
  const bad: string[] = [];
  for (const [name, value] of Object.entries(data)) {
    const field = BACKUP_FIELDS[name];
    if (!field || value === null || value === undefined) continue;
    if (field.valid(value)) entries.push([name, value]);
    else bad.push(field.label);
  }
  if (bad.length) throw new Error(`백업 파일의 ${bad.join(', ')} 항목이 망가져 있어서 가져오지 않았어요.`);
  if (!entries.length) throw new Error('백업 파일에 가져올 기록이 없어요.');
  return { entries, exportedAt };
}
