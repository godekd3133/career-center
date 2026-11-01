import { Sparkles } from 'lucide-react';
import { useSettings } from '../lib/store.ts';

/** AI 구독을 아직 고르지 않았을 때만 보이는 안내. 설정으로 이끈다 */
export function DemoNote({ what = '회사에 맞춘 결과를 받아요' }: { what?: string }) {
  const [settings] = useSettings();
  if (settings.provider !== 'demo') return null;
  return (
    <a className="demo-note" href="#/me/settings">
      <Sparkles size={16} />
      <span>
        AI 기능은 AI 구독을 고른 뒤에 쓸 수 있어요. <b>AI를 고르면 {what}</b>
      </span>
    </a>
  );
}
