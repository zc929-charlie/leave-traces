/**
 * 【新增文件 · 2026-12-22 · 本轮开发】
 * 活动计次服务：把打卡、照片补记、手动记录统一成一份活动事件，
 * 目标进度由本人已确认的活动重算，不再用按钮直接加百分比。
 */
import { useCallback, useEffect, useState } from 'react'
import { newId } from './id'
import { readScoped, writeScoped } from './storage-scope'
import type { ActivityEvent, ActivityKind, Goal } from './types'

/**
 * 活动计次服务（本地版）。
 *
 * 评审意见要求：手动打卡、影像补记、对话补记都写入同一份活动记录，
 * 目标进度由「本人已确认的活动」重算，而不是点了按钮就 +10%。
 * 后端活动表尚未提供，因此访客与真实账号当前都落在本机存储；
 * 真实账号接服务端 API 之前，界面不得声称已云端同步。
 */
const STORAGE_KEY = 'activities'

export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  training: '运动',
  study: '学习',
  experiment: '实验',
  sleep: '早睡',
}

export const ACTIVITY_SOURCE_LABEL: Record<ActivityEvent['source'], string> = {
  checkin: '今日打卡',
  memory: '照片补记',
  chat: '对话补记',
  manual: '手动记录',
}

function readStored(): ActivityEvent[] | null {
  try {
    const raw = readScoped(STORAGE_KEY)
    if (raw === null) return null
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ActivityEvent[]) : []
  } catch {
    return []
  }
}

/** 返回是否写入成功；存储被禁用时不能假装保存成功。 */
function writeStored(items: ActivityEvent[]): boolean {
  return writeScoped(STORAGE_KEY, JSON.stringify(items))
}

/** 本周（本地周一 00:00，左闭右开）内的一条演示训练记录，对应 demo-3。 */
function seedActivities(now = new Date()): ActivityEvent[] {
  const start = startOfWeek(now).getTime()
  const yesterday = now.getTime() - 24 * 3600 * 1000
  const occurredAt = new Date(Math.min(now.getTime(), Math.max(start + 9 * 3600 * 1000, yesterday)))
  return [
    {
      id: 'act-demo-1',
      activityId: 'training-demo-1',
      goalId: 'demo-g2',
      kind: 'training',
      label: '体育馆 · 羽毛球',
      occurredAt: occurredAt.toISOString(),
      state: 'confirmed',
      source: 'memory',
      sourceMemoryId: 'demo-3',
    },
  ]
}

export function startOfWeek(now = new Date()): Date {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const offset = (day.getDay() + 6) % 7 // 周一为 0
  day.setDate(day.getDate() - offset)
  return day
}

export function inCurrentWeek(iso: string, now = new Date()): boolean {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return false
  const start = startOfWeek(now).getTime()
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return time >= start && time < end.getTime()
}

export function photoInThisWeek(date: string, now = new Date()): boolean {
  return inCurrentWeek(date + 'T12:00:00', now)
}

export function isSameLocalDay(iso: string, now = new Date()): boolean {
  const date = new Date(iso)
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  )
}

/** 同一 activityId 只保留一次，避免重复点击或重复同步造成多次计次。 */
export function dedupeByActivity(items: ActivityEvent[]): ActivityEvent[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (item.state !== 'confirmed') return false
    if (seen.has(item.activityId)) return false
    seen.add(item.activityId)
    return true
  })
}

/** 本周某个计次目标下已确认的训练活动，按时间升序。 */
export function confirmedTraining(activities: ActivityEvent[], goalId: string, now = new Date()): ActivityEvent[] {
  return dedupeByActivity(
    activities.filter((item) => item.kind === 'training' && item.goalId === goalId && inCurrentWeek(item.occurredAt, now)),
  ).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
}

export function weeklyProgress(count: number, target: number): number {
  if (!Number.isFinite(target) || target <= 0) return 0
  return Math.min(100, Math.round((100 * count) / target))
}

export type GoalView = {
  goal: Goal
  progress: number
  counted: boolean
  count: number | null
  target: number | null
}

/** 计次目标从活动记录重算进度；手动目标保持原百分比。 */
export function goalView(goal: Goal, activities: ActivityEvent[], now = new Date()): GoalView {
  if (goal.kind === 'weekly_count' && goal.target && goal.target > 0) {
    const count = confirmedTraining(activities, goal.id, now).length
    return { goal, progress: weeklyProgress(count, goal.target), counted: true, count, target: goal.target }
  }
  return { goal, progress: goal.progress, counted: false, count: null, target: null }
}

export function useActivities(mode: 'guest' | 'local' | 'real' | 'synced') {
  const [items, setItems] = useState<ActivityEvent[]>(() => {
    const stored = readStored()
    if (stored !== null) return stored
    // 只有访客用演示记录起步；本机账号与服务端账号从空数据开始
    if (mode !== 'guest') return []
    const seed = seedActivities()
    writeStored(seed)
    return seed
  })

  // 切换账号或从真实模式回到访客时，重新读取对应数据源
  useEffect(() => {
    const stored = readStored()
    setItems(stored ?? (mode === 'guest' ? seedActivities() : []))
  }, [mode])

  const addActivity = useCallback(
    (input: Omit<ActivityEvent, 'id' | 'state'>): boolean => {
      if (items.some((item) => item.activityId === input.activityId)) return false
      const event: ActivityEvent = { ...input, id: newId(), state: 'confirmed' }
      const next = [...items, event]
      if (!writeStored(next)) return false
      setItems(next)
      return true
    },
    [items],
  )

  const removeActivity = useCallback((id: string): boolean => {
    const next = items.filter((item) => item.id !== id)
    if (!writeStored(next)) return false
    setItems(next)
    return true
  }, [items])

  return { items, addActivity, removeActivity, localOnly: true }
}
