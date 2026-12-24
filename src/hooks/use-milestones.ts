import { useCallback, useEffect, useRef, useState } from 'react';
import { newId } from '../lib/id';
import { ApiClientError, client } from '../lib/api-client';
import type { DataStatus, Milestone } from '../lib/types';
import type { DataMode } from './use-memories';

const GUEST_KEY = 'liuji-milestones';

function readGuest(): Milestone[] {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (raw) return JSON.parse(raw) as Milestone[];
  } catch {
    // 损坏则回退空列表
  }
  return [];
}

function writeGuest(list: Milestone[]) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(list));
}

export function useMilestones(mode: DataMode) {
  const [status, setStatus] = useState<DataStatus>(
    mode === 'guest' ? 'ready' : 'loading',
  );
  const [milestones, setMilestones] = useState<Milestone[]>(
    mode === 'guest' ? readGuest() : [],
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const seqRef = useRef(0);

  const reload = useCallback(async () => {
    if (mode === 'guest') {
      setMilestones(readGuest());
      setStatus('ready');
      return;
    }
    const seq = ++seqRef.current;
    setStatus('loading');
    setError('');
    try {
      const res = await client.get<{ items: Milestone[] }>('/milestones');
      if (seq === seqRef.current) {
        setMilestones(res.items);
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

  const createMilestone = useCallback(
    async (input: {
      title: string;
      date: string;
      memoryId?: string | null;
      kind?: string;
    }): Promise<Milestone> => {
      setSubmitting(true);
      try {
        if (mode === 'guest') {
          const item: Milestone = {
            id: newId(),
            title: input.title,
            date: input.date,
            memoryId: input.memoryId ?? null,
            kind: input.kind ?? 'milestone',
            version: 1,
          };
          const next = [...milestones, item];
          setMilestones(next);
          writeGuest(next);
          return item;
        }
        const created = await client.post<Milestone>('/milestones', {
          title: input.title,
          date: input.date,
          memoryId: input.memoryId ?? null,
          kind: input.kind ?? 'milestone',
        });
        setMilestones((v) => [...v, created]);
        return created;
      } finally {
        setSubmitting(false);
      }
    },
    [mode, milestones],
  );

  const updateMilestone = useCallback(
    async (id: string, patch: Partial<Milestone>) => {
      const target = milestones.find((m) => m.id === id);
      if (!target) throw new Error('里程碑不存在');
      if (mode === 'guest') {
        const next = milestones.map((m) =>
          m.id === id ? { ...m, ...patch } : m,
        );
        setMilestones(next);
        writeGuest(next);
        return;
      }
      try {
        const updated = await client.put<Milestone>(`/milestones/${id}`, {
          title: patch.title,
          date: patch.date,
          memoryId: patch.memoryId,
          kind: patch.kind,
          version: target.version,
        });
        setMilestones((v) => v.map((m) => (m.id === id ? updated : m)));
      } catch (e) {
        if (e instanceof ApiClientError && e.status === 409) {
          await reload();
        }
        throw e;
      }
    },
    [mode, milestones, reload],
  );

  const deleteMilestone = useCallback(
    async (id: string) => {
      if (mode === 'guest') {
        const next = milestones.filter((m) => m.id !== id);
        setMilestones(next);
        writeGuest(next);
        return;
      }
      await client.del(`/milestones/${id}`);
      setMilestones((v) => v.filter((m) => m.id !== id));
    },
    [mode, milestones],
  );

  return {
    status,
    milestones,
    error,
    submitting,
    reload,
    createMilestone,
    updateMilestone,
    deleteMilestone,
  };
}
