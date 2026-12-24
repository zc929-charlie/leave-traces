import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, client } from '../lib/api-client';

export interface Letter {
  id: string;
  content: string;
  deliverAt: string;
  letterStatus: string;
  deliveredAt: string | null;
  createdAt: string;
}

export function useLetters() {
  const [items, setItems] = useState<Letter[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await client.get<{ items: Letter[] }>('/letters');
      setItems(res.items);
      setLoading(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(
    async (content: string, localDateTime: string) => {
      const deliverAt = new Date(localDateTime).toISOString();
      setSubmitting(true);
      try {
        const created = await client.post<Letter>('/letters', {
          content,
          deliverAt,
        });
        setItems((v) => [...v, created]);
      } finally {
        setSubmitting(false);
      }
    },
    [],
  );

  const cancel = useCallback(async (id: string) => {
    const updated = await client.post<Letter>(`/letters/${id}/cancel`);
    setItems((v) => v.map((l) => (l.id === id ? updated : l)));
  }, []);

  return {
    items,
    loading,
    error,
    submitting,
    reload,
    create,
    cancel,
  };
}
