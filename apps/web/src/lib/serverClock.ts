/**
 * 이 기기 시계와 서버 시계의 차이. 동기화는 "더 최근에 바꾼 쪽"을 남기는데, 기기 시계가 틀리면 옛 값이 새 값을 덮는다.
 * 동기화 응답의 Date 헤더로 차이를 배워 두고, 동기화 시각(at)을 찍을 때 더한다.
 * Date 헤더는 초 단위라 30초보다 작은 차이는 무시한다. 이 기기에만 둔다 (기기마다 시계가 다르다)
 */

const KEY = 'cc.clockOffset.v1';
const IGNORE_UNDER = 30_000;

let offset = (() => {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
})();

/** 서버 기준 지금 시각 (ms) */
export const serverNow = (): number => Date.now() + offset;
/** 서버 기준 지금 시각 (ISO). 동기화 시계에 찍는 값 */
export const serverIso = (): string => new Date(serverNow()).toISOString();

/** 응답의 Date 헤더로 차이를 고친다. sentAt은 요청을 보낸 이 기기 시각 (왕복 시간의 절반을 빼려고) */
export function learnServerTime(res: Response, sentAt: number) {
  const header = res.headers.get('date');
  const server = header ? Date.parse(header) : NaN;
  if (!Number.isFinite(server)) return;
  const now = Date.now();
  // Date 헤더는 초를 버려서 평균 0.5초 이르다
  const diff = server + 500 - (sentAt + now) / 2;
  const next = Math.abs(diff) < IGNORE_UNDER ? 0 : Math.round(diff);
  if (next === offset) return;
  offset = next;
  try {
    if (next) localStorage.setItem(KEY, String(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* 저장하지 못해도 이번에 켜 둔 동안은 쓴다 */
  }
}
