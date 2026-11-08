import { localDay } from './date.ts';
import { eventName, type Goal } from './journey.ts';

/**
 * 목표의 면접, 서류 마감, 전형 일정을 캘린더에 넣을 일정으로 모은다. 파일(.ics)로 만드는 건 calendar-file.ts.
 */

export interface CalendarItem {
  uid: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM */
  time?: string;
  kind: 'interview' | 'deadline' | 'event';
}

/** 오늘부터의 일정만 모은다. 보관한 목표와 이미 지원한 공고의 마감은 뺀다 */
export function goalCalendarItems(goals: Goal[], today = new Date()): CalendarItem[] {
  const from = localDay(today);
  const items: CalendarItem[] = [];
  for (const g of goals) {
    if (g.archivedAt) continue;
    const who = [g.company, g.role].filter(Boolean).join(' ');
    if (g.interviewDate) items.push({ uid: `${g.id}-interview`, title: `${who} 면접`, date: g.interviewDate, time: g.interviewTime, kind: 'interview' });
    if (g.posting?.deadline && !g.application) items.push({ uid: `${g.id}-deadline`, title: `${g.company} 서류 마감`, date: g.posting.deadline.slice(0, 10), kind: 'deadline' });
    for (const e of g.schedule ?? []) items.push({ uid: `${g.id}-${e.id}`, title: `${g.company} ${eventName(e)}`, date: e.date, time: e.time, kind: 'event' });
  }
  return items.filter((i) => /^\d{4}-\d{2}-\d{2}$/.test(i.date) && i.date >= from).sort((a, b) => `${a.date}${a.time ?? ''}`.localeCompare(`${b.date}${b.time ?? ''}`));
}
