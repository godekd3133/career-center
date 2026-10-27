import type { ProviderId } from '@cc/core';
import { api } from './api.ts';
import { readSettings, writeSettings } from './store.ts';

/**
 * 쓸 수 있으면 먼저 고르는 순서: 회사 채용 페이지까지 찾아볼 수 있는 내 구독.
 * 커리어센터 AI는 체험(정해진 횟수)으로 먼저 써 보게 하고, 대신 고르지 않는다.
 */
const PREFER: ProviderId[] = ['claude-subscription', 'chatgpt-subscription'];

/**
 * 처음 쓰는 사람이 체험 모드에 머물지 않게, 연결된 AI가 있으면 대신 골라 둔다.
 * 사용자가 설정에서 직접 고른 뒤에는 건드리지 않는다.
 */
export async function autoPickProvider(): Promise<void> {
  const s = readSettings();
  if (s.providerChosen || s.provider !== 'demo') return;
  try {
    const list = await api.providers();
    const pick = PREFER.find((id) => list.some((p) => p.id === id && p.available));
    if (pick) writeSettings({ ...readSettings(), provider: pick });
  } catch {
    // 서버에 닿지 않으면 다음에 다시 본다
  }
}
