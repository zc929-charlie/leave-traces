import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, client } from '../lib/api-client';

export interface Candidate {
  id: string;
  placeId: string | null;
  deviceId: string | null;
  mediaId: string | null;
  matchStatus: string;
  matchScore: number | null;
  expiresAt: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export type CandidateFilter = 'pending' | 'confirmed' | 'ignored' | 'expired' | 'all';

export function useCandidates(onChanged?: () => void) {
  const [items, setItems] = useState<Candidate[]>([]);
  const [filter, setFilter] = useState<CandidateFilter>('pending');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const reload = useCallback(
    async (status: CandidateFilter = filter) => {
      setLoading(true);
      setError('');
      try {
        const res = await client.get<{ items: Candidate[] }>(
          `/candidates?status=${encodeURIComponent(status)}`,
        );
        setItems(res.items);
        setLoading(false);
      } catch (e) {
        setError(e instanceof ApiClientError ? e.message : '加载失败');
        setLoading(false);
      }
    },
    [filter],
  );

  useEffect(() => {
    void reload(filter);
  }, [filter, reload]);

  const changeFilter = useCallback((status: CandidateFilter) => {
    setFilter(status);
  }, []);

  const confirm = useCallback(
    async (id: string) => {
      setBusy(id);
      try {
        const updated = await client.post<Candidate>(`/candidates/${id}/confirm`);
        setItems((v) => v.map((c) => (c.id === id ? updated : c)));
        onChanged?.();
      } finally {
        setBusy(null);
      }
    },
    [onChanged],
  );

  const ignore = useCallback(
    async (id: string) => {
      setBusy(id);
      try {
        const updated = await client.post<Candidate>(`/candidates/${id}/ignore`);
        setItems((v) => v.map((c) => (c.id === id ? updated : c)));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  return {
    items,
    filter,
    loading,
    error,
    busy,
    reload,
    changeFilter,
    confirm,
    ignore,
  };
}
