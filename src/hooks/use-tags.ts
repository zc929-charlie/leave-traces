import { useCallback, useEffect, useRef, useState } from 'react';
import { newId } from '../lib/id';
import { ApiClientError, client } from '../lib/api-client';
import type { DataStatus, Tag } from '../lib/types';
import type { DataMode } from './use-memories';

const GUEST_KEY = 'liuji-tags';

function readGuest(): Tag[] {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (raw) return JSON.parse(raw) as Tag[];
  } catch {
    // 损坏则回退空列表
  }
  return [];
}

function writeGuest(list: Tag[]) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(list));
}

export function useTags(mode: DataMode) {
  const [status, setStatus] = useState<DataStatus>(
    mode === 'guest' ? 'ready' : 'loading',
  );
  const [tags, setTags] = useState<Tag[]>(mode === 'guest' ? readGuest() : []);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const seqRef = useRef(0);

  const reload = useCallback(async () => {
    if (mode === 'guest') {
      setTags(readGuest());
      setStatus('ready');
      return;
    }
    const seq = ++seqRef.current;
    setStatus('loading');
    setError('');
    try {
      const res = await client.get<{ items: Tag[] }>('/tags');
      if (seq === seqRef.current) {
        setTags(res.items);
        setStatus('ready');
      }
    } catch (e) {
      if (seq === seqRef.current) {
        setError(e instanceof ApiClientError ? e.message : '加载失败');
        setStatus('error');
      }
    }
  }, [mode]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createTag = useCallback(
    async (input: { name: string; color?: string | null }): Promise<Tag> => {
      setSubmitting(true);
      try {
        if (mode === 'guest') {
          const item: Tag = {
            id: newId(),
            name: input.name,
            color: input.color ?? null,
            usageCount: 0,
          };
          const next = [...tags, item];
          setTags(next);
          writeGuest(next);
          return item;
        }
        const created = await client.post<Tag>('/tags', {
          name: input.name,
          color: input.color ?? null,
        });
        setTags((v) => [...v, created]);
        return created;
      } finally {
        setSubmitting(false);
      }
    },
    [mode, tags],
  );

  const updateTag = useCallback(
    async (id: string, patch: Partial<Pick<Tag, 'name' | 'color'>>) => {
      const target = tags.find((t) => t.id === id);
      if (!target) throw new Error('标签不存在');
      if (mode === 'guest') {
        const next = tags.map((t) =>
          t.id === id ? { ...t, ...patch } : t,
        );
        setTags(next);
        writeGuest(next);
        return;
      }
      const updated = await client.put<Tag>(`/tags/${id}`, {
        name: patch.name,
        color: patch.color,
      });
      setTags((v) => v.map((t) => (t.id === id ? updated : t)));
    },
    [mode, tags],
  );

  const deleteTag = useCallback(
    async (id: string) => {
      if (mode === 'guest') {
        const next = tags.filter((t) => t.id !== id);
        setTags(next);
        writeGuest(next);
        return;
      }
      await client.del(`/tags/${id}`);
      setTags((v) => v.filter((t) => t.id !== id));
    },
    [mode, tags],
  );

  return {
    status,
    tags,
    error,
    submitting,
    reload,
    createTag,
    updateTag,
    deleteTag,
  };
}
