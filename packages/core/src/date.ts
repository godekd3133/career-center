// 날짜 계산은 모두 기기 시간대를 따른다. toISOString()은 UTC라서 한국에서는 오전 0~9시에 하루 전 날짜가 나온다.

/** 기기 시간대의 날짜 'YYYY-MM-DD'. ISO 시각 문자열을 넘기면 그 시각의 기기 날짜 */
export function localDay(d: Date | string = new Date()): string {
  const t = typeof d === 'string' ? new Date(d) : d;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

/** 'YYYY-MM-DD'까지 남은 날 (오늘이면 0, 지났으면 음수). 두 날짜 모두 기기 날짜로 센다 */
export function daysUntil(day: string, now: Date = new Date()): number {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = localDay(now).split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
}
