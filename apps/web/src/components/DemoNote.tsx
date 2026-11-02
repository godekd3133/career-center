import { Sparkles } from 'lucide-react';
import { useSettings } from '../lib/store.ts';

/** AI 구독을 아직 고르지 않았을 때만 보이는 안내. 설정으로 이끈다 */
export function DemoNote({ what = '회사에 맞춘 결과를 받아요' }: { what?: string }) {
  const [settings] = useSettings();
  if (settings.provider !== 'demo') return null;
  return (
    <a className="demo-note" href="#/me/plan">
      <Sparkles size={16} />
      <span>
        커리어센터 구독을 시작하거나 쓰고 있는 AI를 고르면 AI 기능을 쓸 수 있어요. <b>구독하면 {what}</b>
      </span>
    </a>
  );
}
