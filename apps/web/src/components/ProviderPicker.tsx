import { useEffect, useState } from 'react';
import type { ProviderStatus } from '@cc/core';
import { api } from '../lib/api.ts';

export function useProviders() {
  const [list, setList] = useState<ProviderStatus[] | null>(null);
  const [error, setError] = useState('');
  const reload = () => {
    setError('');
    api.providers().then(setList).catch((e) => setError(e.message));
  };
  useEffect(reload, []);
  return { list, error, reload };
}
