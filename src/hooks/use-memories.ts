import { demoImage } from '../lib/demo-tools';
import { newId } from '../lib/id';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiClientError,
  client,
  getAccessToken,
} from '../lib/api-client';
import { initialMemories } from '../lib/demo-data';
import { readScoped, writeScoped } from '../lib/storage-scope';
import {
  toLocalDateInput,
  withAccessToken,
  type DataStatus,
  type Memory,
} from '../lib/types';

/**
 * real：走正式后端接口（当前 api/ 缺 db/schema，暂不可用）
 * synced：服务端账号，但数据读写仍走本地作用域缓存，由 state-sync 整包同步到演示后端
 * local：本机账号；guest：访客
 */
export type DataMode = 'real' | 'synced' | 'guest' | 'local';

interface RemoteMemory {
  id: string;
  mediaId: string;
  src: string;
  capturedAt: string;
  title: string;
  note: string | null;
  location: string | null;
  mood: string | null;
  tag: string | null;
  version: number;
}

export interface MemoryInput {
  file?: File | null;
  fields: {
    src: string;
    date: string;
    title: string;
    note: string;
    location: string;
    mood: string;
    tag: string;
    source?: string;
    device?: string;
    demoCandidateId?: number;
  };
}

const GUEST_KEY = 'memories';

function mapRemote(m: RemoteMemory): Memory {
  return {
    id: m.id,
    mediaId: m.mediaId,
    src: withAccessToken(m.src, getAccessToken()),
    date: toLocalDateInput(m.capturedAt),
    title: m.title,
    note: m.note ?? '',
    location: m.location ?? '',
    mood: m.mood ?? '',
    tag: m.tag ?? '',
    source: '校园留迹',
    device: '已同步',
    version: m.version,
  };
}

function readGuest(mode: DataMode = 'guest'): Memory[] {
  try {
    const raw = readScoped(GUEST_KEY);
    if (raw) return (JSON.parse(raw) as Memory[]).map(m => ({ ...m, src: demoImage(m.src) }));
  } catch {
    // 损坏则回退初始数据
  }
  return mode === 'guest' ? initialMemories : [];
}

function writeGuest(list: Memory[]): boolean {
  return writeScoped(GUEST_KEY, JSON.stringify(list));
}

export function useMemories(mode: DataMode) {
  const [status, setStatus] = useState<DataStatus>(
    mode !== 'real' ? 'ready' : 'loading',
  );
  const [memories, setMemories] = useState<Memory[]>(
    mode !== 'real' ? readGuest(mode) : [],
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const seqRef = useRef(0);

  const reload = useCallback(async () => {
    if (mode !== 'real') {
      setMemories(readGuest(mode));
      setStatus('ready');
      return;
    }
    const seq = ++seqRef.current;
    setStatus('loading');
    setError('');
    try {
      const res = await client.get<{ items: RemoteMemory[] }>(
        '/memories?limit=100',
      );
      if (seq === seqRef.current) {
        setMemories(res.items.map(mapRemote));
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

  const createMemory = useCallback(
    async (input: MemoryInput): Promise<Memory> => {
      const f = input.fields;
      setSubmitting(true);
      try {
        if (mode !== 'real') {
          const item: Memory = {
            id: newId(),
            src: f.src,
            date: f.date,
            title: f.title,
            note: f.note,
            location: f.location,
            mood: f.mood,
            tag: f.tag,
            source: f.source ?? '本地 Demo',
            device: f.device ?? '访客模式',
            demoCandidateId: f.demoCandidateId,
          };
          const next = [item, ...memories];
          if (!writeGuest(next)) {
            throw new ApiClientError(0, 'STORAGE_FULL', '浏览器存储空间不足，请先导出备份并删除部分照片再试');
          }
          setMemories(next);
          return item;
        }

        if (!input.file) {
          throw new ApiClientError(400, 'NO_FILE', '真实账号需要先选择图片文件');
        }
        const form = new FormData();
        form.append('file', input.file);
        form.append('purpose', 'memory');
        const up = await client.upload<{ media: { id: string } }>(
          '/media',
          form,
        );
        const created = await client.post<RemoteMemory>('/memories', {
          mediaId: up.media.id,
          capturedAt: new Date(f.date).toISOString(),
          title: f.title,
          note: f.note || null,
          location: f.location || null,
          mood: f.mood || null,
          tag: f.tag || null,
        });
        const item = mapRemote(created);
        setMemories((v) => [item, ...v]);
        return item;
      } finally {
        setSubmitting(false);
      }
    },
    [mode, memories],
  );

  const removeMemory = useCallback(
    async (id: string) => {
      if (mode !== 'real') {
        const next = memories.filter((m) => m.id !== id);
        if (!writeGuest(next)) throw new ApiClientError(0, 'STORAGE_FULL', '修改未保存，请检查浏览器存储空间。');
        setMemories(next);
        return;
      }
      const target = memories.find((m) => m.id === id);
      if (!target) return;
      await client.del(`/memories/${id}`);
      setMemories((v) => v.filter((m) => m.id !== id));
    },
    [mode, memories],
  );

  const updateMemory = useCallback(
    async (id: string, patch: Partial<Memory>) => {
      const target = memories.find((m) => m.id === id);
      if (!target) throw new Error('记忆不存在');

      if (mode !== 'real') {
        const next = memories.map((m) =>
          m.id === id ? { ...m, ...patch } : m,
        );
        if (!writeGuest(next)) throw new ApiClientError(0, 'STORAGE_FULL', '修改未保存，请检查浏览器存储空间。');
        setMemories(next);
        return;
      }
      try {
        const updated = await client.put<RemoteMemory>(`/memories/${id}`, {
          title: patch.title,
          note: patch.note ?? null,
          location: patch.location ?? null,
          mood: patch.mood ?? null,
          tag: patch.tag ?? null,
          capturedAt: patch.date
            ? new Date(patch.date).toISOString()
            : undefined,
          version: target.version,
        });
        setMemories((v) =>
          v.map((m) => (m.id === id ? mapRemote(updated) : m)),
        );
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 409 || e.code === 'VERSION_CONFLICT')) {
          await reload();
        }
        throw e;
      }
    },
    [mode, memories, reload],
  );

  return {
    status,
    memories,
    error,
    submitting,
    reload,
    createMemory,
    updateMemory,
    removeMemory,
  };
}
