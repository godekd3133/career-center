import { useEffect, useState } from 'react';
import type { ProviderStatus } from '@cc/core';
import { api } from '../lib/api.ts';

export function useProviders() {
  const [list, setList] = useState<ProviderStatus[] | null>(null);
  const [error, setError] = useState('');
  const reload = () => {
    setError('');
    api.providers().then(setList).catch(() => setError('AI 목록을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'));
  };
  useEffect(reload, []);
  return { list, error, reload };
}
