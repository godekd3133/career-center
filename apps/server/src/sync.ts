import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ProviderError } from './providers/types.ts';

/**
 * 기기 간 동기화 보관함.
 * 기기가 동기화 코드로 암호화한 덩어리만 받아 둔다. 서버는 코드도, 내용도 모른다.
 * 보관함 id는 코드에서 만든 해시라서 코드 없이는 어느 보관함인지도 알 수 없다.
 *
 * 디스크가 끝없이 차지 않게:
 * - 보관함 수와 전체 크기에 상한을 둔다
 * - 한 IP가 쓰는 빈도와 새로 만드는 보관함 수를 묶는다
 * - 오래 쓰지 않은 보관함은 지운다 (켜 둔 기기는 1분마다 올리므로 쓰는 중이면 지워지지 않는다)
 */

const DIR = () => join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'sync');
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const limits = () => ({
  maxVaults: num(process.env.SYNC_MAX_VAULTS, 5000),
  maxTotalBytes: num(process.env.SYNC_MAX_TOTAL_MB, 2048) * 1024 * 1024,
  idleMs: num(process.env.SYNC_IDLE_DAYS, 180) * 86400_000,
  /** IP 하나가 10분에 쓸 수 있는 횟수 */
  writesPer10Min: num(process.env.SYNC_WRITES_PER_10MIN, 120),
  /** IP 하나가 하루에 새로 만들 수 있는 보관함 수 */
  newPerDay: num(process.env.SYNC_NEW_VAULTS_PER_DAY, 10),
});

export const VaultId = z.string().regex(/^[a-f0-9]{64}$/);
export const VaultBody = z.object({
  iv: z.string().max(64),
  data: z.string().max(8_000_000),
  updatedAt: z.string().datetime(),
});
export type VaultBody = z.infer<typeof VaultBody>;

// ───────── 보관함 목록 (크기와 마지막으로 쓴 시각) ─────────

let index: Map<string, { size: number; at: number }> | null = null;
let lastPrune = 0;

async function loadIndex() {
  if (index) return index;
  const next = new Map<string, { size: number; at: number }>();
  try {
    for (const name of await readdir(DIR())) {
      const id = name.replace(/\.json$/, '');
      if (!VaultId.safeParse(id).success) continue;
      const st = await stat(join(DIR(), name)).catch(() => null);
      if (st) next.set(id, { size: st.size, at: st.mtimeMs });
    }
  } catch {
    /* 아직 폴더가 없음 */
  }
  index = next;
  return index;
}

const totalBytes = (m: Map<string, { size: number }>) => [...m.values()].reduce((a, v) => a + v.size, 0);

/** 오래 쓰지 않은 보관함을 지운다. 하루에 한 번만 돈다 (force면 바로) */
export async function pruneVaults(force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastPrune < 86400_000) return 0;
  lastPrune = now;
  const m = await loadIndex();
  const { idleMs } = limits();
  let removed = 0;
  for (const [id, v] of m) {
    if (now - v.at < idleMs) continue;
    await unlink(join(DIR(), `${id}.json`)).catch(() => undefined);
    m.delete(id);
    removed++;
  }
  return removed;
}

// ───────── IP별 쓰기 빈도 ─────────

const writes = new Map<string, number[]>();
const creates = new Map<string, number[]>();

function hit(bucket: Map<string, number[]>, key: string, windowMs: number, max: number): boolean {
  const now = Date.now();
  const recent = (bucket.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    bucket.set(key, recent);
    return false;
  }
  recent.push(now);
  bucket.set(key, recent);
  // 오래된 IP 기록이 쌓이지 않게 가끔 비운다
  if (bucket.size > 10_000) for (const [k, v] of bucket) if (!v.some((t) => now - t < windowMs)) bucket.delete(k);
  return true;
}

// ───────── 읽기, 쓰기 ─────────

export async function getVault(id: string): Promise<VaultBody | null> {
  try {
    return JSON.parse(await readFile(join(DIR(), `${id}.json`), 'utf8')) as VaultBody;
  } catch {
    return null;
  }
}

export async function putVault(id: string, body: VaultBody, ip = 'unknown'): Promise<void> {
  const lim = limits();
  if (!hit(writes, ip, 10 * 60_000, lim.writesPer10Min)) throw new ProviderError('동기화를 너무 자주 했어요. 잠시 뒤에 다시 해 주세요.', 429);
  await pruneVaults();
  const m = await loadIndex();
  const json = JSON.stringify(body);
  const size = Buffer.byteLength(json);
  const prev = m.get(id);
  if (!prev) {
    if (m.size >= lim.maxVaults) throw new ProviderError('지금은 새 동기화를 시작할 수 없어요. 잠시 뒤에 다시 해 주세요.', 503);
    if (!hit(creates, ip, 86400_000, lim.newPerDay)) throw new ProviderError('오늘은 새 동기화를 더 시작할 수 없어요. 내일 다시 해 주세요.', 429);
  }
  if (totalBytes(m) - (prev?.size ?? 0) + size > lim.maxTotalBytes) throw new ProviderError('지금은 동기화 공간이 부족해요. 잠시 뒤에 다시 해 주세요.', 503);
  await mkdir(DIR(), { recursive: true });
  await writeFile(join(DIR(), `${id}.json`), json);
  m.set(id, { size, at: Date.now() });
}

/** 테스트용: 메모리 상태를 비운다 */
export function resetSyncState() {
  index = null;
  lastPrune = 0;
  writes.clear();
  creates.clear();
}
