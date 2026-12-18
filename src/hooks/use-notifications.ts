import { useCallback, useEffect, useState } from 'react';
import { ApiClientError, client } from '../lib/api-client';

export interface Notice {
  id: string;
  type: string;
  title: string;
  body: string;
  refType: string | null;
  refId: string | null;
  readAt: string | null;
  createdAt: string;
}

export function useNotifications() {
  const [items, setItems] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await client.get<{ items: Notice[] }>('/notifications');
      setItems(res.items);
      const count = await client.get<{ count: number }>(
        '/notifications/unread-count',
      );
      setUnread(count.count);
      setLoading(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '加载失败');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const markRead = useCallback(async (id: string) => {
    await client.post(`/notifications/${id}/read`);
    setItems((v) =>
      v.map((n) =>
        n.id === id ? { ...n, readAt: new Date().toISOString() } : n,
      ),
    );
    setUnread((u) => Math.max(0, u - 1));
  }, []);

  const markAllRead = useCallback(async () => {
    await client.post('/notifications/read-all');
    const now = new Date().toISOString();
    setItems((v) => v.map((n) => ({ ...n, readAt: now })));
    setUnread(0);
  }, []);

  return { items, unread, loading, error, reload, markRead, markAllRead };
}
