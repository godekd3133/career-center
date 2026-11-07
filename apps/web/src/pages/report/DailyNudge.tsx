import { BellRing } from 'lucide-react';
import { useState } from 'react';
import { enableNotifications, notifyEnabled, notifySupported, syncReminders } from '../../lib/notify.ts';
import { useGoals, useSettings } from '../../lib/store.ts';
import { toast } from '../../lib/celebrate.ts';

/** 지금 시각을 30분 단위로 맞춘 HH:MM. 오늘 한 시간에 내일도 하기 쉽다 */
function slotNow(d = new Date()): string {
  const m = d.getMinutes() < 30 ? '00' : '30';
  return `${String(d.getHours()).padStart(2, '0')}:${m}`;
}

/**
 * 오늘의 3분 면접을 마친 직후 한 번만 묻는다: 내일도 이 시간에 알려 드릴까요?
 * 이미 매일 알림을 받고 있거나, 한 번 괜찮다고 했거나, 기기가 알림을 못 받으면 보이지 않는다.
 */
export function DailyNudge() {
  const [settings, setSettings] = useSettings();
  const [goals] = useGoals();
  const [error, setError] = useState('');
  const time = slotNow();
  // 브라우저에서 알림을 막아 둔 사람에게는 눌러도 안 되는 버튼을 보이지 않는다
  const blocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';
  if (settings.dailyAsked || (notifyEnabled() && settings.dailyTime) || !notifySupported().ok || blocked) return null;
  const yes = async () => {
    setError('');
    try {
      await enableNotifications();
      setSettings((s) => ({ ...s, dailyTime: time, dailyAsked: true }));
      await syncReminders(goals, time);
      toast('내일 알려 드릴게요', `매일 ${time}에 한 문제씩 보내 드려요. 설정에서 시간을 바꿀 수 있어요.`);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="card daily-nudge">
      <BellRing size={22} />
      <div>
        <strong>내일도 {time}에 한 문제 알려 드릴까요?</strong>
        <p className="small muted">오늘 한 시간에 하면 이어 가기 쉬워요.</p>
        {error && <p className="small">{error}</p>}
        <div className="row">
          <button className="btn btn--primary btn--sm" onClick={yes}>
            알려 주세요
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setSettings((s) => ({ ...s, dailyAsked: true }))}>
            괜찮아요
          </button>
        </div>
      </div>
    </div>
  );
}
