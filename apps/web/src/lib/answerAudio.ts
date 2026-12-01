import Dexie, { type Table } from 'dexie';

/**
 * 내 답변 녹음 다시 듣기.
 * - 기록 저장소(kv.ts, 'career-center')와 다른 IndexedDB('career-center-audio')에 둔다. 그래서 동기화, 백업 파일, 내보내기에 들어가지 않고 이 기기에만 남는다
 * - 면접 기록(sessionId) + 질문(questionId) + 몇 번째 답(attempt)마다 하나
 * - 기기마다 최근 답변 30개, 합쳐서 150MB까지만 둔다. 넘으면 오래된 것부터 지운다
 * - 면접 기록을 지우면 deleteAnswerAudio(sessionId), 설정의 "모두 삭제"는 clearAllAnswerAudio()를 함께 불러야 한다
 * - IndexedDB를 못 쓰는 곳(일부 사생활 보호 모드)에서는 저장하지 않고 조용히 넘어간다 (다시 듣기만 안 보인다)
 */

interface AudioRow {
  /** `${sessionId}|${questionId}|${attempt}` */
  key: string;
  sessionId: string;
  questionId: string;
  attempt: number;
  blob: Blob;
  size: number;
  type: string;
  savedAt: number;
  durationMs?: number;
}

export interface AnswerAudioInfo {
  sessionId: string;
  questionId: string;
  attempt: number;
  size: number;
  savedAt: string;
  durationMs?: number;
}

export const ANSWER_AUDIO_MAX_COUNT = 30;
export const ANSWER_AUDIO_MAX_BYTES = 150 * 1024 * 1024;

class AudioDb extends Dexie {
  answers!: Table<AudioRow, string>;
  constructor() {
    super('career-center-audio');
    this.version(1).stores({ answers: 'key, sessionId, savedAt' });
  }
}

let db: AudioDb | null = null;
let broken = false;
async function open(): Promise<AudioDb | null> {
  if (broken || typeof indexedDB === 'undefined') return null;
  try {
    db ??= new AudioDb();
    await db.open();
    return db;
  } catch (err) {
    console.warn('답변 녹음 저장소를 열지 못했어요', err);
    broken = true;
    db = null;
    return null;
  }
}

const keyOf = (sessionId: string, questionId: string, attempt: number) => `${sessionId}|${questionId}|${attempt}`;

/** 최근 것부터 남기고 개수와 용량을 넘는 것은 지운다 (지금 넣은 것은 남긴다) */
async function trim(d: AudioDb, keep: string): Promise<void> {
  const rows = await d.answers.orderBy('savedAt').reverse().toArray();
  let bytes = 0;
  let count = 0;
  const drop: string[] = [];
  for (const r of rows) {
    if (r.key !== keep && (count >= ANSWER_AUDIO_MAX_COUNT || bytes + r.size > ANSWER_AUDIO_MAX_BYTES)) {
      drop.push(r.key);
      continue;
    }
    count += 1;
    bytes += r.size;
  }
  if (drop.length) await d.answers.bulkDelete(drop);
}

/**
 * 답변 녹음을 이 기기에 남긴다. 같은 칸에 다시 넣으면 바꾼다. 저장했으면 true.
 * 한 개가 150MB를 넘거나 비었으면 넣지 않는다
 */
export async function saveAnswerAudio(sessionId: string, questionId: string, attempt: number, blob: Blob | null, opts: { durationMs?: number } = {}): Promise<boolean> {
  if (!blob || !blob.size || blob.size > ANSWER_AUDIO_MAX_BYTES) return false;
  const d = await open();
  if (!d) return false;
  const key = keyOf(sessionId, questionId, attempt);
  try {
    await d.answers.put({ key, sessionId, questionId, attempt, blob, size: blob.size, type: blob.type, savedAt: Date.now(), ...(opts.durationMs ? { durationMs: Math.round(opts.durationMs) } : {}) });
    await trim(d, key);
    return true;
  } catch (err) {
    // 저장 공간이 모자라면 (QuotaExceededError) 다시 듣기만 빠진다
    console.warn('답변 녹음을 저장하지 못했어요', err);
    return false;
  }
}

/**
 * 다시 들을 주소(blob:). attempt를 빼면 그 질문의 가장 마지막 답. 없으면 null.
 * 다 쓰면 부르는 쪽이 URL.revokeObjectURL(url)로 풀어 준다 (화면을 떠날 때)
 */
export async function getAnswerAudioUrl(sessionId: string, questionId: string, attempt?: number): Promise<string | null> {
  const d = await open();
  if (!d) return null;
  try {
    let row: AudioRow | undefined;
    if (attempt !== undefined) row = await d.answers.get(keyOf(sessionId, questionId, attempt));
    else {
      const rows = await d.answers.where('sessionId').equals(sessionId).filter((r) => r.questionId === questionId).toArray();
      row = rows.sort((a, b) => b.attempt - a.attempt)[0];
    }
    return row ? URL.createObjectURL(row.blob) : null;
  } catch {
    return null;
  }
}

/** 저장된 녹음 파일 그대로. 연결이 끊긴 동안 한 답을 다시 받아 적을 때 쓴다 (pendingResume.ts). 없으면 null */
export async function getAnswerAudioBlob(sessionId: string, questionId: string, attempt: number): Promise<Blob | null> {
  const d = await open();
  if (!d) return null;
  try {
    return (await d.answers.get(keyOf(sessionId, questionId, attempt)))?.blob ?? null;
  } catch {
    return null;
  }
}

/** 이 면접 기록에 남은 답변 녹음 목록 (다시 듣기 버튼을 보일지 정할 때) */
export async function listAnswerAudio(sessionId: string): Promise<AnswerAudioInfo[]> {
  const d = await open();
  if (!d) return [];
  try {
    const rows = await d.answers.where('sessionId').equals(sessionId).toArray();
    return rows.map((r) => ({ sessionId: r.sessionId, questionId: r.questionId, attempt: r.attempt, size: r.size, savedAt: new Date(r.savedAt).toISOString(), ...(r.durationMs ? { durationMs: r.durationMs } : {}) }));
  } catch {
    return [];
  }
}

/** 면접 기록을 지울 때 그 기록의 녹음을 모두 지운다. questionId를 주면 그 질문 것만 */
export async function deleteAnswerAudio(sessionId: string, questionId?: string): Promise<void> {
  const d = await open();
  if (!d) return;
  const q = d.answers.where('sessionId').equals(sessionId);
  await (questionId ? q.filter((r) => r.questionId === questionId) : q).delete();
}

/** 남은 면접 기록에 없는 녹음을 지운다 (기록을 지우고 되돌리기 시간이 지난 뒤, 목표를 지워 기록이 함께 사라졌을 때) */
export async function pruneAnswerAudio(keepSessionIds: ReadonlySet<string>): Promise<void> {
  const d = await open();
  if (!d) return;
  try {
    await d.answers.filter((r) => !keepSessionIds.has(r.sessionId)).delete();
  } catch {
    /* 다음에 다시 치운다 */
  }
}

/** 설정의 "모두 삭제": 이 기기의 답변 녹음을 모두 지운다 */
export async function clearAllAnswerAudio(): Promise<void> {
  const d = await open();
  if (!d) return;
  await d.answers.clear();
}
