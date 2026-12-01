/**
 * 읽은 결과를 잠시 기억해 두는 메모리 저장소. 넣을 때마다 개수 상한을 지켜서
 * 어느 주소(공고, 회사 공고, 홈페이지)로 들어와도 끝없이 커지지 않는다. 넘치면 가장 먼저 넣은 것부터 뺀다.
 */
export interface CacheEntry {
  at: number;
  value: unknown;
  status: number;
}

export class ResultCache {
  private readonly map = new Map<string, CacheEntry>();
  constructor(private readonly max = 2000) {}

  /** ttlMs 안에 넣은 것만 돌려준다. 지난 것은 지운다 */
  get(key: string, ttlMs: number, now = Date.now()): CacheEntry | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (now - hit.at < ttlMs) return hit;
    this.map.delete(key);
    return undefined;
  }

  set(key: string, value: unknown, status: number, now = Date.now()): void {
    // 다시 넣으면 맨 뒤(가장 새것)로 옮긴다
    this.map.delete(key);
    this.map.set(key, { at: now, value, status });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }

  get size() {
    return this.map.size;
  }
}
