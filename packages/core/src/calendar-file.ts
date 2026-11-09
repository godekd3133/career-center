import { createEvents, type DateArray, type EventAttributes } from 'ics';
import type { CalendarItem } from './calendar.ts';

/**
 * 캘린더 파일(.ics)을 만든다 (ics 라이브러리). 라이브러리가 커서 index.ts로 내보내지 않고, 앱은 버튼을 누를 때 불러온다.
 * 일정마다 id를 고정해 두어서, 다시 넣으면 캘린더 앱이 같은 일정을 고친다 (겹쳐 생기지 않는다).
 * 알림은 앱 알림과 같게: 시각이 있으면 90분 전, 날짜만 있으면 전날 밤 9시.
 */

const dayArray = (date: string): DateArray => date.split('-').map(Number) as DateArray;
const nextDay = (date: string): DateArray => {
  const [y, m, d] = dayArray(date) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
};

/** 캘린더 파일 내용. 넣을 일정이 없으면 null */
export function calendarFile(items: CalendarItem[]): string | null {
  if (!items.length) return null;
  const events: EventAttributes[] = items.map((i) => {
    const base = { uid: `${i.uid}@career-center`, title: i.title, description: '커리어센터에서 넣은 일정이에요.', productId: 'career-center' };
    if (i.time && /^\d{2}:\d{2}$/.test(i.time)) {
      const [h, mi] = i.time.split(':').map(Number);
      return {
        ...base,
        start: [...dayArray(i.date), h, mi] as DateArray,
        startInputType: 'local',
        startOutputType: 'local',
        duration: { hours: 1 },
        alarms: [{ action: 'display', description: i.title, trigger: { minutes: 90, before: true } }],
      };
    }
    return {
      ...base,
      start: dayArray(i.date),
      end: nextDay(i.date),
      // 하루 종일 일정은 그날 0시 기준이라 3시간 전이 전날 밤 9시
      alarms: [{ action: 'display', description: i.title, trigger: { hours: 3, before: true } }],
    };
  });
  const { error, value } = createEvents(events, { productId: 'career-center', calName: '커리어센터' });
  if (error || !value) throw error ?? new Error('캘린더 파일을 만들지 못했어요');
  return value;
}
