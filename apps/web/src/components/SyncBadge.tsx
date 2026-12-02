import { useEffect, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { syncStalled, syncState } from '../lib/sync.ts';

/**
 * 동기화가 멈췄을 때 어느 화면에서나 보이는 작은 배지. 누르면 설정의 동기화 칸으로 간다.
 * 설정 화면에서는 그 칸이 직접 알려 주니 띄우지 않는다
 */
export function SyncBadge({ hidden = false }: { hidden?: boolean }) {
  const [stalled, setStalled] = useState(() => syncStalled(syncState()));
  useEffect(() => {
    const on = () => setStalled(syncStalled(syncState()));
    window.addEventListener('cc-sync', on);
    return () => window.removeEventListener('cc-sync', on);
  }, []);
  if (!stalled || hidden) return null;
  return (
    <a
      href="#/me/settings/sync"
      role="status"
      className="alert small"
      style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 16px 0', textDecoration: 'none' }}
    >
      <CloudOff size={16} aria-hidden />
      <span>동기화가 멈췄어요. 눌러서 확인해 주세요</span>
    </a>
  );
}
