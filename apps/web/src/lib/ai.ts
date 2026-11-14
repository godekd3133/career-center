import type { ProviderId } from '@cc/core';
import { api } from './api.ts';
import { readSettings, writeSettings } from './store.ts';

/**
 * 쓸 수 있으면 먼저 고르는 순서: 커리어센터 AI (따로 설정 없이 무료 몫으로 바로 쓴다), 없으면 이 컴퓨터에 이미 로그인된 구독.
 * ChatGPT 구독은 테스트용이라 개발 빌드에서만 고른다
 */
const PREFER: ProviderId[] = ['anthropic-api', 'claude-subscription', ...(import.meta.env.DEV ? (['chatgpt-subscription'] as const) : [])];

/**
 * AI를 아직 고르지 않았으면 쓸 수 있는 것을 대신 골라 둔다. 시작 흐름에서 AI를 묻지 않으므로 처음 열 때 여기서 정한다.
 * 사용자가 설정에서 직접 고른 뒤에는 건드리지 않는다. 쓸 수 있는 것이 없으면 AI 없이 둔다.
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
