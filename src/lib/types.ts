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
  demoCandidateId?: number;
}

/** 目标进展方式：手动推进的百分比，或按本周已确认活动计次。 */
export type GoalKind = 'manual' | 'weekly_count';

export interface Goal {
  id: string;
  title: string;
  category: string;
  deadline: string;
  progress: number;
  next: string;
  color: string;
  version?: number;
  /** 新建目标时必须明确指定，不按标题猜测。旧目标缺省视为 manual。 */
  kind?: GoalKind;
  /** 计次目标的每周目标次数（正整数）。 */
  target?: number;
  /** 计次目标的活动名称，例如「运动」。 */
  activityLabel?: string;
}

export type ActivityKind = 'training' | 'study' | 'experiment' | 'sleep';
export type ActivitySource = 'checkin' | 'memory' | 'chat' | 'manual';

/** 一次已由本人确认的活动事件。同一 activityId 只计一次。 */
export interface ActivityEvent {
  id: string;
  activityId: string;
  goalId: string | null;
  kind: ActivityKind;
  label: string;
  /** ISO 时间；按本地周一 00:00 至下周一 00:00 归入某一周。 */
  occurredAt: string;
  state: 'confirmed';
  source: ActivitySource;
  sourceMemoryId?: string;
  /** 打卡时补充的地点与当时状态，可留空 */
  location?: string;
  status?: string;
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
