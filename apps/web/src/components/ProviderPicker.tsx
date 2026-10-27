import { useEffect, useState } from 'react';
import type { ProviderId, ProviderStatus } from '@cc/core';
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

export function ProviderPicker({ value, onChange }: { value: ProviderId; onChange: (id: ProviderId) => void }) {
  const { list, error, reload } = useProviders();
  if (error)
    return (
      <div className="alert">
        {error} <button className="btn btn--sm" onClick={reload}>다시 확인</button>
      </div>
    );
  if (!list) return <p className="muted">쓸 수 있는 AI를 확인하고 있어요</p>;
  return (
    <div className="providers">
      {list.filter((p) => p.available || p.id !== 'anthropic-api').map((p) => (
        <button key={p.id} disabled={!p.available} className={`provider ${value === p.id ? 'selected' : ''}`} onClick={() => onChange(p.id)}>
          <span className={`dot ${p.available ? 'on' : ''}`} />
          <span className="provider-body">
            <strong>{p.label}</strong>
            <span className="muted small">{p.detail}</span>
            {p.available && <span className="small">{p.webResearch ? '회사 채용 페이지까지 찾아봐요' : '웹 검색은 하지 않아요'}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
