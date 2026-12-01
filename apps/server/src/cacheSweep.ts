import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 서버가 받아 둔 것(회사 정보, 로고)을 담은 폴더를 가끔 치운다.
 * - 쓴 지 maxAgeMs가 지난 파일은 어차피 다시 받으니 지운다
 * - 그래도 maxBytes를 넘으면 오래전에 쓴 것부터 지운다
 * - 끝내지 못하고 남은 임시 파일(.tmp)은 한 시간이 지나면 지운다
 * group으로 짝을 묶으면(로고 그림과 그 설명 파일) 함께 지운다. keep에 걸린 파일은 건드리지 않는다.
 */
export interface SweepOptions {
  maxAgeMs: number;
  maxBytes: number;
  keep?: (name: string) => boolean;
  group?: (name: string) => string;
}

export async function sweepDir(dir: string, opts: SweepOptions, now = Date.now()): Promise<{ removed: number; bytes: number }> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return { removed: 0, bytes: 0 };
  }
  const group = opts.group ?? ((n: string) => n);
  const groups = new Map<string, { files: string[]; size: number; at: number }>();
  let removed = 0;
  for (const name of names) {
    if (opts.keep?.(name)) continue;
    const st = await stat(join(dir, name)).catch(() => null);
    if (!st?.isFile()) continue;
    if (name.endsWith('.tmp')) {
      if (now - st.mtimeMs > 3600_000 && (await unlink(join(dir, name)).then(() => true, () => false))) removed++;
      continue;
    }
    const key = group(name);
    const g = groups.get(key) ?? { files: [], size: 0, at: 0 };
    g.files.push(name);
    g.size += st.size;
    g.at = Math.max(g.at, st.mtimeMs);
    groups.set(key, g);
  }
  const drop = async (g: { files: string[] }) => {
    for (const f of g.files) if (await unlink(join(dir, f)).then(() => true, () => false)) removed++;
  };
  let total = 0;
  const alive: { files: string[]; size: number; at: number }[] = [];
  for (const g of groups.values()) {
    if (now - g.at > opts.maxAgeMs) await drop(g);
    else {
      alive.push(g);
      total += g.size;
    }
  }
  if (total > opts.maxBytes) {
    alive.sort((a, b) => a.at - b.at);
    for (const g of alive) {
      if (total <= opts.maxBytes) break;
      await drop(g);
      total -= g.size;
    }
  }
  return { removed, bytes: total };
}

/**
 * 치우기를 미뤄서 한다: 처음 부를 때(서버가 켜진 뒤 처음 쓸 때) 한 번, 그 뒤로는 한 시간에 한 번까지.
 * 요청을 기다리게 하지 않도록 바로 돌아오고, 치우기는 뒤에서 돈다. 실패해도 서버는 그대로 돈다.
 */
export function lazySweeper(run: () => Promise<unknown>, everyMs = 3600_000) {
  let last = 0;
  let running = false;
  return () => {
    const now = Date.now();
    if (running || now - last < everyMs) return;
    last = now;
    running = true;
    setImmediate(() => {
      run()
        .catch((err) => console.warn('cache sweep', err))
        .finally(() => {
          running = false;
        });
    });
  };
}
