import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * 기기 간 동기화 보관함.
 * 기기가 동기화 코드로 암호화한 덩어리만 받아 둔다. 서버는 코드도, 내용도 모른다.
 * 보관함 id는 코드에서 만든 해시라서 코드 없이는 어느 보관함인지도 알 수 없다.
 */

const DIR = join(process.env.CC_DATA_HOME || join(process.cwd(), '.cache'), 'sync');

export const VaultId = z.string().regex(/^[a-f0-9]{64}$/);
export const VaultBody = z.object({
  iv: z.string().max(64),
  data: z.string().max(8_000_000),
  updatedAt: z.string().datetime(),
});
export type VaultBody = z.infer<typeof VaultBody>;

export async function getVault(id: string): Promise<VaultBody | null> {
  try {
    return JSON.parse(await readFile(join(DIR, `${id}.json`), 'utf8')) as VaultBody;
  } catch {
    return null;
  }
}

export async function putVault(id: string, body: VaultBody): Promise<void> {
  await mkdir(DIR, { recursive: true });
  await writeFile(join(DIR, `${id}.json`), JSON.stringify(body));
}
