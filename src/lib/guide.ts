import type { Memory } from './types'

export type RecordText = Pick<Memory, 'id' | 'date' | 'location' | 'title' | 'note' | 'tag' | 'mood'>
export type Plan = { id: string; title: string; next: string; deadline: string; progress: number }
export type Archive = { today: string; records: RecordText[]; plans: Plan[]; facts: string[]; focus?: string }
export type Proposal = {
  kind: 'remember' | 'goal' | 'next' | 'note' | 'share' | 'invite'
  id?: string
  text: string
  step?: string
}
export type Answer = { text: string; ids?: string[]; action?: Proposal }
export type Line = Answer & { role: 'user' | 'assistant' }

// Only send archive text to the local service. Never pass image URLs, file data or device identifiers.
export function describe({ id, date, title, location, note, tag, mood }: Memory): RecordText {
  return { id, date, title, location, note, tag, mood }
}
export function findRecords(records: RecordText[], query = '', from = '', to = '') {
  const q = query
    .toLowerCase()
    .trim()
    .replace(/图书馆/g, '图文信息中心')
    .replace(/实验室/g, '实验楼')
  const words = q.split(/[\s，、,]+/).filter(Boolean)
  return records.filter((m) => {
    if ((from && m.date < from) || (to && m.date > to)) return false
    const line = [m.location, m.title, m.note, m.tag, m.mood, m.date]
      .join(' ')
      .toLowerCase()
      .replace(/图书馆/g, '图文信息中心')
      .replace(/实验室/g, '实验楼')
    return words.every((w) => line.includes(w))
  })
}
export const labels = {
  remember: '记住这条',
  goal: '查看新目标',
  next: '调整下一步',
  note: '补充随记',
  share: '预览班级投稿',
  invite: '复制邀请',
}
export function lookup(question: string, a: Archive): Answer {
  const q = question.trim()
  if (/^(?:你|还)?记住了(什么|哪些)/.test(q)) return { text: a.facts.join('\n') || '还没有保存的记忆。' }
  const fact = q.match(/^(?:请|帮我)?记住[，,:：\s]*(.+)$/)?.[1]
  if (fact)
    return { text: '确认后会保存在当前档案中。', action: { kind: 'remember', text: fact.slice(0, 160) } }
  if (/你记得|记住了|我的偏好|长期记忆/.test(q)) return { text: a.facts.join('\n') || '还没有保存的记忆。' }
  const goal = q.match(/^(?:请|帮我)?(?:添加|新建|创建|设定|定)(?:一个|个)?目标[，,:：\s]*(.+)$/)?.[1]
  if (goal)
    return { text: '可以在计划里补充日期和第一步。', action: { kind: 'goal', text: goal.slice(0, 80) } }
  const change = q.match(/^(.+?)的?下一步(?:改为|改成|是|[:：])(.+)$/)
  if (change) {
    const targets = a.plans.filter((g) =>
      g.title.includes(change[1].replace(/^(把|将)/, '').replace(/的$/, '')),
    )
    if (targets.length === 1)
      return { text: targets[0].title, action: { kind: 'next', id: targets[0].id, text: change[2] } }
  }
  if (/计划|下周|目标|进度/.test(q) && !/补记|投稿|邀请|补充/.test(q))
    return {
      text:
        a.plans.map((g) => g.title + ' · ' + g.progress + '%\n' + (g.next || '未设下一步')).join('\n\n') ||
        '还没有目标。',
    }
  const focus = a.records.find((m) => m.id === a.focus)
  const add = q.match(/^(?:帮我)?(?:补记|补充随记|补充记录)[，,:：\s]*(.+)$/)?.[1]
  if (add)
    return focus
      ? { text: focus.title, ids: [focus.id], action: { kind: 'note', text: add, id: focus.id } }
      : { text: '请打开要补记的照片，点「和留迹聊聊这段经历」。' }
  if (/^(?:帮我)?(?:邀请|约)/.test(q))
    return {
      text: '邀请草稿，复制后可自行发送。',
      action: {
        kind: 'invite',
        text: q.replace(/^(?:帮我)?(?:邀请|约)/, '').replace(/[。？！?]$/, '') + '，有空一起吗？',
      },
    }
  const share = /投稿|班级共创|班级相册/.test(q)
  const keyword = q.replace(/^(搜索|查找|找找|查一下)[：: ]*/, '')
  const date = q.match(/\d{4}-\d{2}-\d{2}/)?.[0] || ''
  let hits = findRecords(a.records, keyword, date, date)
  if (focus && q === '查看这张随记') hits = [focus]
  if (!hits.length) {
    const key = keyword.replace(
      /给班级相册|班级共创|班级相册|投稿|帮我|一张|这张|照片|找一下|找找|查找|搜索|请|最近|查看|回顾|记录|经历|状态|总结一下|的|我|一下|准备|[，。？?：:\s]/g,
      '',
    )
    const terms = [...new Set(a.records.map((m) => m.location).filter((w) => w && key.includes(w)))]
    const pool = findRecords(a.records, '', date, date)
    if (!key) hits = focus && share ? [focus] : pool
    else if (terms.length) hits = pool.filter((m) => terms.includes(m.location))
    else {
      const pairs = key.length > 1 ? Array.from(key.matchAll(/(?=(..))/g), (m) => m[1]) : [key]
      const ranked = pool
        .map((m) => ({ m, n: pairs.filter((w) => findRecords([m], w).length).length }))
        .sort((a, b) => b.n - a.n)
      hits = ranked.filter((x) => x.n > 0 && x.n === ranked[0].n).map((x) => x.m)
    }
  }
  if (share && focus && /这张|^准备班级投稿$/.test(q)) hits = [focus]
  if (!hits.length) return { text: '没有匹配的记录。可以试试地点、日期或随记里的关键词。' }
  const m = hits[0]
  if (share)
    return {
      text: '这张可以先做成班级投稿草稿。',
      ids: [m.id],
      action: { kind: 'share', id: m.id, text: m.title },
    }
  return {
    text:
      hits.length === 1
        ? m.note || m.title
        : '找到 ' + hits.length + ' 条记录' + (hits.length > 5 ? '，先看最近五条。' : '。'),
    ids: hits.slice(0, 5).map((m) => m.id),
  }
}
