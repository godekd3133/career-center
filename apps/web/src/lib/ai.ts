import type { ProviderId } from '@cc/core';
import { api } from './api.ts';
import { readSettings, writeSettings } from './store.ts';

/** 쓸 수 있으면 먼저 고르는 순서: 내 구독, 없으면 커리어센터 AI (구독하지 않아도 무료 몫이 있다) */
const PREFER: ProviderId[] = ['claude-subscription', 'chatgpt-subscription', 'anthropic-api'];

/**
 * AI를 아직 고르지 않았으면 쓸 수 있는 것을 대신 골라 둔다.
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
