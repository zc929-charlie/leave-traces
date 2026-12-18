/** 前端展示用的统一数据结构（真实账号与访客 Demo 共用）。 */
export interface Memory {
  id: string;
  src: string;
  date: string; // YYYY-MM-DD
  title: string;
  note: string;
  location: string;
  mood: string;
  tag: string;
  source?: string;
  device?: string;
  version?: number;
  mediaId?: string;
}

export interface Goal {
  id: string;
  title: string;
  category: string;
  deadline: string;
  progress: number;
  next: string;
  color: string;
  version?: number;
}

export interface Milestone {
  id: string;
  title: string;
  date: string;
  memoryId: string | null;
  kind: string;
  version: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string | null;
  usageCount: number;
}

export type DataStatus = 'loading' | 'ready' | 'error';

/** ISO 时间（UTC）→ 本地 YYYY-MM-DD，供日期输入框与卡片展示。 */
export function toLocalDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 给需要鉴权的媒体路径追加当前访问令牌，供 <img> 直接加载。 */
export function withAccessToken(path: string, token: string | null): string {
  if (!token) return path;
  return `${path}?access_token=${encodeURIComponent(token)}`;
}
