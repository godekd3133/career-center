import { z } from 'zod';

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

// 옛 백업도 가져오게, 꼭 있어야 하는 칸만 보고 나머지 칸은 그대로 둔다
const record = z.record(z.string(), z.unknown());
const withId = z.looseObject({ id: z.string() });
const listOfIds = z.array(withId);

const FIELD_SCHEMAS = {
  profile: z.looseObject({ name: z.string(), experiences: listOfIds }),
  sessions: z.array(z.looseObject({ id: z.string(), answers: z.array(z.unknown()), questions: z.array(z.unknown()) })),
  settings: z.looseObject({ provider: z.string() }),
  tests: listOfIds,
  goals: z.array(z.looseObject({ id: z.string(), company: z.string() })),
  quests: listOfIds,
  weakness: record,
  avatar: z.looseObject({ look: z.string() }),
  inbox: listOfIds,
  savedJobs: listOfIds,
  // 예전에는 백업의 local 칸에 글 그대로 들어 있었다 (웹 store.ts가 옛 파일도 읽는다)
  tough: record,
  gapAnswer: record,
  gamesBest: z.record(z.string(), z.number()),
} satisfies Record<string, z.ZodType>;

const LABELS: Record<keyof typeof FIELD_SCHEMAS, string> = {
  profile: '내 정보',
  sessions: '면접 기록',
  settings: '설정',
  tests: '검사 결과',
  goals: '목표',
  quests: '준비 과제',
  weakness: '약점 지도',
  avatar: '햄스터 꾸미기',
  inbox: '알림함',
  savedJobs: '저장한 공고',
  tough: '곤란한 질문',
  gapAnswer: '공백기 답',
  gamesBest: '게임 최고 점수',
};

/** 항목 이름 → 사람에게 보여 줄 이름과 검사 */
export const BACKUP_FIELDS: Record<string, { label: string; valid: (v: unknown) => boolean }> = Object.fromEntries(
  (Object.keys(FIELD_SCHEMAS) as (keyof typeof FIELD_SCHEMAS)[]).map((k) => [k, { label: LABELS[k], valid: (v: unknown) => FIELD_SCHEMAS[k].safeParse(v).success }]),
);

/** 버전이 붙은 새 형식의 겉모양 */
const backupShell = z.looseObject({ version: z.number(), data: record, exportedAt: z.unknown().optional() });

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
    const shell = backupShell.safeParse(raw);
    if (!shell.success) throw new Error('백업 파일 형식이 아니에요.');
    if (shell.data.version > BACKUP_VERSION) throw new Error('더 새 버전의 앱에서 만든 백업이에요. 앱을 새로 고친 뒤 다시 해 주세요.');
    data = shell.data.data;
    exportedAt = typeof shell.data.exportedAt === 'string' ? shell.data.exportedAt : null;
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
