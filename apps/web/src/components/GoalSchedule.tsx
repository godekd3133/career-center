import { Fragment, useState } from 'react';
import { Bell, CalendarArrowDown, CalendarPlus, Trash2 } from 'lucide-react';
import { daysUntil, eventName, goalCalendarItems, GOAL_EVENT_KINDS, isTaskEvent, type Goal, type GoalEvent, type GoalEventKind, type TaskCheck } from '@cc/core';
import { TaskCheckpoints } from './TaskCheck.tsx';
import { uid, useGoals, useSettings } from '../lib/store.ts';
import { enableNotifications, notifyEnabled, notifySupported, syncReminders } from '../lib/notify.ts';
import { toast } from '../lib/celebrate.ts';
import { saveFile } from '../lib/download.ts';

/**
 * 면접 말고 다른 전형 일정 (인적성 검사, 과제 제출, 2차 면접 등).
 * 넣어 두면 오늘 할 일과 알림(전날 밤, 시작 90분 전)이 이 날짜에 맞춰진다.
 */
export function GoalSchedule({ goal, update }: { goal: Goal; update: (patch: Partial<Goal>) => void }) {
  const [kind, setKind] = useState<GoalEventKind>('인적성 검사');
  const [label, setLabel] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const events = [...(goal.schedule ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const add = () => {
    if (!date) return;
    const e: GoalEvent = { id: uid(), kind, date, ...(kind === '기타' ? { label: label.trim() } : {}), ...(time ? { time } : {}) };
    update({ schedule: [...(goal.schedule ?? []), e] });
    setDate('');
    setTime('');
    setLabel('');
  };
  // 지우고 잠깐 되돌릴 수 있게 한다 (목표 지우기와 같은 모양). 되돌릴 때는 지금 목표를 다시 읽어 그 사이 바뀐 일정을 덮지 않는다
  const [, setGoals] = useGoals();
  const remove = (id: string) => {
    const gone = (goal.schedule ?? []).find((e) => e.id === id);
    if (!gone) return;
    update({ schedule: (goal.schedule ?? []).filter((e) => e.id !== id) });
    toast('일정을 지웠어요', `${eventName(gone)} ${gone.date}`, {
      ms: 6000,
      action: { label: '되돌리기', run: () => setGoals((list) => list.map((g) => (g.id === goal.id && !(g.schedule ?? []).some((e) => e.id === id) ? { ...g, schedule: [...(g.schedule ?? []), gone] } : g))) },
    });
  };
  // 과제 기간 체크포인트를 켜고 끄거나 적은 글을 저장한다
  const setTask = (id: string, task: TaskCheck | undefined) =>
    update({ schedule: (goal.schedule ?? []).map((e) => (e.id === id ? (task ? { ...e, task } : (({ task: _t, ...rest }) => rest)(e)) : e)) });
  // 면접, 서류 마감, 전형 일정 중 오늘부터 남은 것
  const upcoming = goalCalendarItems([goal]);
  const toCalendar = async () => {
    const { calendarFile } = await import('@cc/core/src/calendar-file.ts');
    const text = calendarFile(upcoming);
    if (!text) return;
    const saved = await saveFile(new Blob([text], { type: 'text/calendar' }), `${goal.company || '커리어센터'}-일정.ics`);
    if (saved === 'shared' || saved === 'downloaded') toast(`일정 ${upcoming.length}개를 캘린더 파일로 만들었어요`, '파일을 열면 캘린더 앱에 들어가요. 다시 넣어도 겹치지 않고 바뀐 날짜로 고쳐져요.');
  };

  return (
    <section className="goal-schedule">
      <h3>다른 전형 일정</h3>
      <p className="muted small">인적성 검사, 과제 제출, 2차 면접 날짜를 넣으면 그날에 맞춰 할 일과 알림을 드려요.</p>
      {events.length > 0 && (
        <ul className="schedule-list">
          {events.map((e) => {
            const left = daysUntil(e.date);
            return (
              <Fragment key={e.id}>
              <li className={left < 0 ? 'past' : ''}>
                <span className="schedule-when">{left === 0 ? '오늘' : left > 0 ? `D-${left}` : '지남'}</span>
                <span className="grow">
                  <strong>{eventName(e)}</strong>
                  <span className="muted small">
                    {' '}
                    {e.date}
                    {e.time ? ` ${e.time}` : ''}
                  </span>
                </span>
                <button className="icon-only" onClick={() => remove(e.id)} aria-label={`${eventName(e)} 일정 지우기`}>
                  <Trash2 size={18} />
                </button>
              </li>
              {isTaskEvent(e) && left >= 0 && <li className="schedule-task"><TaskCheckpoints event={e} onChange={(t) => setTask(e.id, t)} /></li>}
              </Fragment>
            );
          })}
        </ul>
      )}
      <div className="schedule-add">
        <select value={kind} onChange={(e) => setKind(e.target.value as GoalEventKind)} aria-label="전형 종류">
          {GOAL_EVENT_KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        {kind === '기타' && <input value={label} placeholder="전형 이름" onChange={(e) => setLabel(e.target.value)} aria-label="전형 이름" />}
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="날짜" />
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="시작 시각 (알면)" />
        <button className="btn btn--sm" disabled={!date || (kind === '기타' && !label.trim())} onClick={add}>
          <CalendarPlus size={16} /> 넣기
        </button>
      </div>
      {upcoming.length > 0 && (
        <div className="schedule-add">
          <button className="btn btn--sm btn--ghost" onClick={() => void toCalendar()}>
            <CalendarArrowDown size={16} /> 내 캘린더에 넣기
          </button>
        </div>
      )}
    </section>
  );
}

const NUDGE_KEY = 'cc.notify.nudge.closed';

/** 날짜가 있는 목표인데 알림이 꺼져 있으면, 그 자리에서 켜자고 권한다 */
export function NotifyNudge({ goal }: { goal: Goal }) {
  const [goals] = useGoals();
  const [settings] = useSettings();
  const [closed, setClosed] = useState(() => {
    try {
      return localStorage.getItem(NUDGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(notifyEnabled);
  const hasDate = !!goal.interviewDate || (goal.schedule ?? []).length > 0 || (!!goal.posting?.deadline && !goal.application);
  const supported = notifySupported();
  if (!hasDate || on || closed || !supported.ok) return null;
  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(NUDGE_KEY, '1');
    } catch {
      /* noop */
    }
  };
  const turnOn = async () => {
    setBusy(true);
    try {
      await enableNotifications();
      await syncReminders(goals, settings.dailyTime ?? null);
      setOn(true);
      toast('알림을 켰어요. 마감과 면접 전날에 알려 드릴게요.');
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="notify-nudge">
      <Bell size={20} />
      <span className="grow small">서류 마감과 면접 전날을 놓치지 않게 알림을 켤까요?</span>
      <button className="btn btn--sm" disabled={busy} onClick={() => void turnOn()}>
        알림 켜기
      </button>
      <button className="link-btn small" onClick={close}>
        괜찮아요
      </button>
    </div>
  );
}
