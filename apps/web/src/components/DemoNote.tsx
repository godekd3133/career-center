import { Sparkles } from 'lucide-react';
import { useSettings } from '../lib/store.ts';
import { useTrialInfo } from '../lib/trial.ts';

/**
 * 체험 모드일 때만 보이는 안내.
 * - 커리어센터 AI로 체험 중이면 이번 달 남은 횟수를 알려 준다
 * - 다 썼거나 커리어센터 AI가 없으면 정해 둔 예시라는 걸 알리고 AI 연결로 이끈다
 */
export function DemoNote({ what = '회사에 맞춘 결과를 받아요' }: { what?: string }) {
  const [settings] = useSettings();
  const trial = useTrialInfo(settings.provider === 'demo');
  if (settings.provider !== 'demo') return null;
  if (trial?.inApp && trial.left > 0)
    return (
      <a className="demo-note" href="#/me/settings">
        <Sparkles size={16} />
        <span>
          체험 중이에요. 이번 달 <b>{trial.left}번</b> 더 커리어센터 AI로 써 볼 수 있어요.
        </span>
      </a>
    );
  return (
    <a className="demo-note" href="#/me/settings">
      <Sparkles size={16} />
      <span>
        {trial?.inApp ? '이번 달 체험을 다 써서 예시로 보여 드려요. ' : '체험 모드로 만든 예시예요. '}
        <b>AI를 고르면 {what}</b>
      </span>
    </a>
  );
}
