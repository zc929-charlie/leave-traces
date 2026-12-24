/**
 * 【新增文件 · 2026-12-22 · 本轮开发】
 * 访客演示候选影像的共享数据源：首页候选卡与收件箱共用同一份忽略状态。
 */
import { useEffect, useState } from 'react'
import { demoImage, localDay } from './demo-tools'
import { readScoped, writeScoped } from './storage-scope'
import type { Memory } from './types'

/** 访客演示用的校园候选影像；真实账号走收件箱接口，不使用这份数据。 */
export type DemoCandidate = {
  id: number
  src: string
  title: string
  location: string
  date: string
  time: string
  device: string
  score: string
}

export type CandidateStatus = '待确认' | '已收藏' | '已忽略'

export const demoCandidates: DemoCandidate[] = [
  { id: 1, src: demoImage('/images/study.jpg'), title: '在图书馆的一次专注讨论', location: '图书馆', date: localDay(-1), time: '15:42', device: '图书馆入口影像终端', score: '演示匹配 98.2%' },
  { id: 2, src: demoImage('/images/project.jpg'), title: '项目讨论结束后的一刻', location: '图书馆', date: localDay(-1), time: '14:18', device: '图书馆入口影像终端', score: '演示匹配 96.7%' },
  { id: 3, src: demoImage('/images/sport.jpg'), title: '今天也留了一点时间给运动', location: '体育馆', date: localDay(-2), time: '18:06', device: '体育馆入口影像终端', score: '演示匹配 97.4%' },
]

const IGNORED_KEY = 'demo-ignored'
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function readIgnoredCandidates(): number[] {
  try {
    const raw = JSON.parse(readScoped(IGNORED_KEY) || '[]')
    return Array.isArray(raw) ? (raw as number[]) : []
  } catch {
    return []
  }
}

/** 返回是否写入成功；存储被禁用时界面不能显示“已忽略”。 */
export function ignoreCandidate(id: number): boolean {
  const next = [...new Set([...readIgnoredCandidates(), id])]
  if (!writeScoped(IGNORED_KEY, JSON.stringify(next))) return false
  emit()
  return true
}

export function candidateStatus(candidate: DemoCandidate, memories: Memory[], ignored: number[]): CandidateStatus {
  if (memories.some((memory) => memory.demoCandidateId === candidate.id)) return '已收藏'
  if (ignored.includes(candidate.id)) return '已忽略'
  return '待确认'
}

export function pendingCandidates(memories: Memory[], ignored: number[]): DemoCandidate[] {
  return demoCandidates.filter((candidate) => candidateStatus(candidate, memories, ignored) === '待确认')
}

/** 收件箱与首页共用同一份忽略状态，切页后计数保持一致。 */
export function useIgnoredCandidates(): number[] {
  const [ignored, setIgnored] = useState<number[]>(readIgnoredCandidates)
  useEffect(() => {
    const listener = () => setIgnored(readIgnoredCandidates())
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return ignored
}
