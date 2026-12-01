import { randomBytes } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 파일을 한 번에 바꾼다: 같은 폴더의 임시 파일에 다 쓴 뒤 이름만 바꾼다.
 * 쓰는 도중에 서버가 꺼지거나 다른 요청이 읽어도 예전 내용이나 새 내용 중 하나만 보인다 (반쯤 쓴 파일이 남지 않는다).
 * mode를 주면 임시 파일을 그 권한으로 만들고, 이름을 바꾼 파일도 그 권한을 그대로 갖는다.
 */
export async function writeFileAtomic(file: string, data: string | Uint8Array, opts: { mode?: number } = {}): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, data, opts.mode === undefined ? undefined : { mode: opts.mode });
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

/**
 * 같은 열쇠(파일)에 대한 일을 차례로 한다. 앞의 일이 실패해도 다음 일은 돈다.
 * 같은 파일을 동시에 두 번 쓰면 나중에 온 쓰기가 앞의 쓰기를 기다린다.
 */
export function serialByKey() {
  const tails = new Map<string, Promise<unknown>>();
  return function run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const prev = tails.get(key) ?? Promise.resolve();
    const next = prev.then(job, job);
    const tail = next.catch(() => undefined);
    tails.set(key, tail);
    // 기다리는 일이 없으면 목록에서 뺀다 (보관함 수만큼 쌓이지 않게)
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return next;
  };
}
