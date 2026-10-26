import { Sparkles } from 'lucide-react';
import { useSettings } from '../lib/store.ts';

/**
 * 체험 모드일 때만 보이는 안내. 체험 모드 결과는 정해 둔 예시라서,
 * 회사에 맞춘 결과처럼 보이지 않게 어디서 만든 건지 알려 주고 AI 연결로 이끈다.
 */
export function DemoNote({ what = '회사에 맞춘 결과를 받아요' }: { what?: string }) {
  const [settings] = useSettings();
  if (settings.provider !== 'demo') return null;
  return (
    <a className="demo-note" href="#/me/settings">
      <Sparkles size={16} />
      <span>
        체험 모드로 만든 예시예요. <b>AI를 고르면 {what}</b>
      </span>
    </a>
  );
}
