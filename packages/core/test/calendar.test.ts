import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalCalendarItems, type Goal } from '../src/index.ts';
import { calendarFile } from '../src/calendar-file.ts';

const goal = (patch: Partial<Goal> = {}): Goal => ({ id: 'g1', company: '카카오', role: '백엔드 개발', postingText: '', extraNotes: '', interviewDate: '', createdAt: '', ...patch });
const today = new Date(2026, 9, 19, 9);

test('면접, 서류 마감, 전형 일정을 오늘부터 날짜순으로 모은다', () => {
  const items = goalCalendarItems(
    [
      goal({
        interviewDate: '2026-10-28',
        interviewTime: '14:00',
        posting: { source: 'x', url: 'u', deadline: '2026-10-22' },
        schedule: [
          { id: 'e1', kind: '인적성 검사', date: '2026-10-25' },
          { id: 'e0', kind: '과제 제출', date: '2026-10-10' },
        ],
      }),
      goal({ id: 'g2', company: '네이버', interviewDate: '2026-11-01', archivedAt: '2026-10-01' }),
    ],
    today,
  );
  assert.deepEqual(
    items.map((i) => [i.title, i.date, i.time ?? '']),
    [
      ['카카오 서류 마감', '2026-10-22', ''],
      ['카카오 인적성 검사', '2026-10-25', ''],
      ['카카오 백엔드 개발 면접', '2026-10-28', '14:00'],
    ],
    '지난 일정과 보관한 목표는 뺀다',
  );
});

test('지원한 공고의 마감은 넣지 않는다', () => {
  const items = goalCalendarItems([goal({ posting: { source: 'x', url: 'u', deadline: '2026-10-22' }, application: { status: 'applied', at: '' } })], today);
  assert.equal(items.length, 0);
  assert.equal(calendarFile(items), null);
});

test('캘린더 파일: 시각이 있으면 90분 전, 날짜만 있으면 하루 종일 일정에 전날 밤 알림', () => {
  const ics = calendarFile(goalCalendarItems([goal({ interviewDate: '2026-10-28', interviewTime: '14:00', schedule: [{ id: 'e1', kind: '인적성 검사', date: '2026-10-31' }] })], today))!;
  const flat = ics.replace(/\r\n /g, '');
  assert.match(flat, /BEGIN:VCALENDAR/);
  assert.match(flat, /X-WR-CALNAME:커리어센터/);
  assert.match(flat, /UID:g1-interview@career-center/);
  assert.match(flat, /DTSTART:20261028T140000\r\n/);
  assert.match(flat, /TRIGGER:-PT90M/);
  assert.match(flat, /DTSTART;VALUE=DATE:20261031/);
  assert.match(flat, /DTEND;VALUE=DATE:20261101/, '달이 바뀌는 다음 날도 맞게');
  assert.match(flat, /TRIGGER:-PT3H/);
  assert.match(flat, /SUMMARY:카카오 인적성 검사/);
});
