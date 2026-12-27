import { useCallback, useEffect, useRef, useState } from 'react';
import { newId } from '../lib/id';
import {
  ApiClientError,
  client,
} from '../lib/api-client';
import { initialGoals } from '../lib/demo-data';
import { readScoped, writeScoped } from '../lib/storage-scope';
import type { DataStatus, Goal } from '../lib/types';
import type { DataMode } from './use-memories';

interface RemoteGoal {
  id: string;
  title: string;
  category: string;
  deadline: string | null;
  progress: number;
  next: string | null;
  color: string | null;
  version: number;
  kind?: 'manual' | 'weekly_count' | null;
  target?: number | null;
  activityLabel?: string | null;
}

const GUEST_KEY = 'goals';

function mapRemote(g: RemoteGoal): Goal {
  return {
    id: g.id,
    title: g.title,
    category: g.category,
    deadline: g.deadline ?? '',
    progress: g.progress,
    next: g.next ?? '',
    color: g.color ?? '',
    version: g.version,
    kind: g.kind ?? 'manual',
    target: g.target ?? undefined,
    activityLabel: g.activityLabel ?? undefined,
  };
}

function readGuest(mode: DataMode = 'guest'): Goal[] {
  try {
    const raw = readScoped(GUEST_KEY);
    if (raw) return JSON.parse(raw) as Goal[];
  } catch {
    // 损坏则回退初始数据
  }
  return mode === 'guest' ? initialGoals : [];
}

function writeGuest(list: Goal[]) {
  if (!writeScoped(GUEST_KEY, JSON.stringify(list))) {
    throw new ApiClientError(0, 'STORAGE_FULL', '目标未保存，请检查浏览器存储空间。');
  }
}

export function useGoals(mode: DataMode) {
  const [status, setStatus] = useState<DataStatus>(
    mode !== 'real' ? 'ready' : 'loading',
  );
  const [goals, setGoals] = useState<Goal[]>(
    mode !== 'real' ? readGuest(mode) : [],
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const seqRef = useRef(0);

  const reload = useCallback(async () => {
    if (mode !== 'real') {
      setGoals(readGuest(mode));
      setStatus('ready');
      return;
    }
    const seq = ++seqRef.current;
    setStatus('loading');
    setError('');
    try {
      const res = await client.get<{ items: RemoteGoal[] }>('/goals');
      if (seq === seqRef.current) {
        setGoals(res.items.map(mapRemote));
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

  const createGoal = useCallback(
    async (input: Omit<Goal, 'id' | 'version'>): Promise<Goal> => {
      setSubmitting(true);
      try {
        if (mode !== 'real') {
          const item: Goal = { ...input, id: newId() };
          const next = [item, ...goals];
          writeGuest(next);
          setGoals(next);
          return item;
        }
        const created = await client.post<RemoteGoal>('/goals', {
          title: input.title,
          category: input.category || '成长',
          deadline: input.deadline || null,
          progress: input.progress,
          next: input.next || null,
          color: input.color || null,
          kind: input.kind ?? 'manual',
          target: input.target ?? null,
          activityLabel: input.activityLabel ?? null,
        });
        const item = mapRemote(created);
        setGoals((v) => [item, ...v]);
        return item;
      } finally {
        setSubmitting(false);
      }
    },
    [mode, goals],
  );

  const updateGoal = useCallback(
    async (id: string, patch: Partial<Goal>) => {
      const target = goals.find((g) => g.id === id);
      if (!target) throw new Error('目标不存在');

      if (mode !== 'real') {
        const next = goals.map((g) => (g.id === id ? { ...g, ...patch } : g));
        writeGuest(next);
        setGoals(next);
        return;
      }
      try {
        const updated = await client.put<RemoteGoal>(`/goals/${id}`, {
          title: patch.title,
          category: patch.category,
          deadline: patch.deadline !== undefined ? patch.deadline || null : undefined,
          progress: patch.progress,
          next: patch.next !== undefined ? patch.next || null : undefined,
          color: patch.color !== undefined ? patch.color || null : undefined,
          version: target.version,
        });
        setGoals((v) => v.map((g) => (g.id === id ? mapRemote(updated) : g)));
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 409 || e.code === 'VERSION_CONFLICT')) {
          await reload();
        }
        throw e;
      }
    },
    [mode, goals, reload],
  );

  const deleteGoal = useCallback(
    async (id: string) => {
      if (mode !== 'real') {
        const next = goals.filter((g) => g.id !== id);
        writeGuest(next);
        setGoals(next);
        return;
      }
      await client.del(`/goals/${id}`);
      setGoals((v) => v.filter((g) => g.id !== id));
    },
    [mode, goals],
  );

  return {
    status,
    goals,
    error,
    submitting,
    reload,
    createGoal,
    updateGoal,
    deleteGoal,
  };
}
