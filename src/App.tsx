import CampusSources from './features/CampusSources'
import { newId } from './lib/id'
import { demoImage, localDay, recentCounts } from '@/lib/demo-tools'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Aperture,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  ChevronRight,
  CloudOff,
  Compass,
  Download,
  Flag,
  Images,
  ImagePlus,
  Inbox,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import ExplorePage from './features/ExplorePage'
import ProfilePage from './features/ProfilePage'
import ReviewPage from './features/ReviewPage'
import TodayCheckIn from './features/TodayCheckIn'
import ClassCoCreatePage from './features/ClassCoCreatePage'
import AssistantFab from './features/AssistantFab'
import AuthGate from './components/AuthGate'
import InboxPage from './components/InboxPage'
import { useAuth } from './lib/auth-context'
import { useMemories } from './hooks/use-memories'
import { useGoals } from './hooks/use-goals'
import { ApiClientError } from './lib/api-client'
import { AiClientError, chatWithAi, checkAiStatus, type AiStatus, type ChatTurn } from './lib/ai-client'
import { goalView, useActivities } from './lib/activities'
import { pendingCandidates, useIgnoredCandidates } from './lib/demo-candidates'
import { maybeFireDailyReminder } from './lib/local-notify'
import type { Goal, GoalKind, Memory } from './lib/types'
import './App.css'

type Page = 'today' | 'album' | 'goals' | 'review' | 'cocreate' | 'inbox' | 'explore' | 'profile'

type ChatMessage = {
  role: 'assistant' | 'user'
  text: string
}

const navItems: { id: Page; label: string; sub: string; icon: typeof Camera }[] = [
  { id: 'today', label: '今日留迹', sub: 'Today', icon: LayoutDashboard },
  { id: 'album', label: '成长相册', sub: 'Memories', icon: Images },
  { id: 'goals', label: '目标计划', sub: 'Milestones', icon: Target },
  { id: 'review', label: '回顾过去', sub: 'Review', icon: TrendingUp },
  { id: 'cocreate', label: '班级共创', sub: 'Co-create', icon: Users },
  { id: 'inbox', label: '收件箱', sub: 'Inbox', icon: Inbox },
  { id: 'explore', label: '记忆探索', sub: 'Explore', icon: Compass },
  { id: 'profile', label: '我的', sub: 'Account', icon: UserRound },
]

/** 移动端底栏只保留五个高频入口，低频模块进二级页。 */
const mobileNav: { id: Page | 'assistant'; label: string; icon: typeof Camera }[] = [
  { id: 'today', label: '今日', icon: LayoutDashboard },
  { id: 'album', label: '足迹', icon: Images },
  { id: 'assistant', label: '助手', icon: Sparkles },
  { id: 'review', label: '成长', icon: TrendingUp },
  { id: 'profile', label: '我的', icon: UserRound },
]

const secondaryItems = navItems.filter((item) => !['today', 'album', 'profile'].includes(item.id))

const pageTitles: Record<Page, { eyebrow: string; title: string; description: string }> = {
  today: { eyebrow: 'MY CAMPUS ARCHIVE', title: '今天，也值得被收藏。', description: '把普通的校园日常，慢慢写成看得见的成长。' },
  album: { eyebrow: 'MEMORY COLLECTION', title: '每一帧，都有来处。', description: '按场景、心情与经历，重新遇见那些真实发生过的时刻。' },
  goals: { eyebrow: 'GROWTH MILESTONES', title: '让目标留下脚印。', description: '把远大的期待拆成小步骤，也把每一次推进记录下来。' },
  review: { eyebrow: 'LOOKING BACK', title: '回望，是为了更好地出发。', description: '近 7 天记录、目标进度与成长关键词放在一起，自动生成统计与调整建议。' },
  cocreate: { eyebrow: 'CLASS CO-CREATION', title: '一个人的记录，也能成为一群人的纪念。', description: '班级共创相册保留审核与权限边界，所有作品统一进入分享导出中心。' },
  inbox: { eyebrow: 'INBOX', title: '通知、候选与未来信。', description: '集中处理待确认影像、消息提醒和写给未来的信。' },
  explore: { eyebrow: 'MEMORY EXPLORER', title: '让回忆，拥有更多可能。', description: '从成长档案到校园身份，把影像变成作品、仪式与共同的纪念。' },
  profile: { eyebrow: 'MY LIUJI', title: '把账号与回忆，交还给自己。', description: '管理个人资料、隐私授权、推送偏好与本地档案。' },
}

function formatDate(date: string) {
  const [, month, day] = date.split('-')
  return `${Number(month)} 月 ${Number(day)} 日`
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = () => {
      const image = new Image()
      image.onerror = reject
      image.onload = () => {
        const scale = Math.min(1, 1200 / image.width)
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(image.width * scale)
        canvas.height = Math.round(image.height * scale)
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char] || char)
}

function Modal({ title, subtitle, onClose, children, wide = false }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal-card ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <button className="icon-button modal-close" onClick={onClose} aria-label="关闭">
          <X size={20} />
        </button>
        <div className="modal-heading">
          <span className="section-kicker">LIUJI · PERSONAL ARCHIVE</span>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
      </section>
    </div>
  )
}

export default function App() {
  const { status: authStatus, user, logout } = useAuth()
  const [guestChosen, setGuestChosen] = useState(false)
  const isReal = authStatus === 'authenticated'
  const isLocal = authStatus === 'local'
  const mode = isReal ? 'synced' : isLocal ? 'local' : 'guest'

  const [page, setPage] = useState<Page>('today')
  const memoryStore = useMemories(mode)
  const goalStore = useGoals(mode)
  const {
    memories,
    status: memoryStatus,
    error: memoryError,
    submitting: memorySubmitting,
    reload: reloadMemories,
    createMemory,
    updateMemory,
    removeMemory,
  } = memoryStore
  const {
    goals,
    status: goalStatus,
    error: goalError,
    submitting: goalSubmitting,
    reload: reloadGoals,
    createGoal,
    updateGoal,
    deleteGoal,
  } = goalStore

  const [modal, setModal] = useState<'memory' | 'goal' | null>(null)
  const [selectedMemory, setSelectedMemory] = useState<Memory | null>(null)
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null)
  const [memoryDraft, setMemoryDraft] = useState({ title: '', note: '', location: '', mood: '', tag: '', date: '' })
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null)
  const [goalDraft, setGoalDraft] = useState({ title: '', category: '', deadline: '', next: '', color: '', progress: 0 })
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'memory' | 'goal'; id: string } | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('全部')
  const [toast, setToast] = useState('')
  const [formError, setFormError] = useState('')
  const [chatInput, setChatInput] = useState('')
  const [thinking, setThinking] = useState(false)
  const [proxyRevision, setProxyRevision] = useState(0)
  useEffect(() => {
    const refresh = () => { setAiStatus(null); setProxyRevision(n => n + 1) }
    window.addEventListener('liuji-proxy-change', refresh)
    return () => window.removeEventListener('liuji-proxy-change', refresh)
  }, [])
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([])
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', text: '你好，我是留迹。可以先问问我最近的记录、目标进度，或让我帮你梳理下一阶段的计划。' },
  ])
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [trainingConfirm, setTrainingConfirm] = useState<{ goalId: string; memoryId?: string; label?: string } | null>(null)
  const activities = useActivities(mode)
  const ignoredCandidates = useIgnoredCandidates()
  const [newMemory, setNewMemory] = useState({ src: '', title: '', note: '', location: '', mood: '充实', tag: '学习记录' })
  const [newGoal, setNewGoal] = useState<{ title: string; category: string; deadline: string; next: string; kind: GoalKind; target: number }>({ title: '', category: '学习成长', deadline: '', next: '', kind: 'manual', target: 2 })
  const pendingFileRef = useRef<File | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  // 探测 AI 服务配置状态（纯静态页面 → Worker 代理）。切换账号时不重新拉取。
  useEffect(() => {
    let alive = true
    checkAiStatus().then((status) => { if (alive) setAiStatus(status) })
    return () => { alive = false }
  }, [proxyRevision])

  // 免费本地提醒：页面打开时每分钟检查一次是否到当天提醒时间
  useEffect(() => {
    const check = () => { void maybeFireDailyReminder(memories.length > 0) }
    check()
    const timer = window.setInterval(check, 60_000)
    return () => window.clearInterval(timer)
  }, [memories.length])

  const days = recentCounts(memories)
  const sortedMemories = useMemo(() => [...memories].sort((a, b) => b.date.localeCompare(a.date)), [memories])
  const filteredMemories = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return sortedMemories.filter((memory) => {
      const matchesFilter = filter === '全部' || memory.tag === filter
      const matchesQuery = !keyword || `${memory.title}${memory.note}${memory.location}${memory.mood}${memory.tag}`.toLowerCase().includes(keyword)
      return matchesFilter && matchesQuery
    })
  }, [sortedMemories, query, filter])

  const goalViews = useMemo(() => goals.map((goal) => goalView(goal, activities.items)), [goals, activities.items])
  const completedGoals = goalViews.filter((view) => view.progress >= 100).length
  const averageProgress = goalViews.length ? Math.round(goalViews.reduce((sum, view) => sum + view.progress, 0) / goalViews.length) : 0
  const weeklyTrainingGoal = goals.find((goal) => goal.kind === 'weekly_count')
  const pending = pendingCandidates(memories, ignoredCandidates)
  const showDemoCandidates = !isReal && !isLocal
  const tags = ['全部', ...Array.from(new Set(memories.map((memory) => memory.tag)))]

  function navigate(next: Page) {
    setPage(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function openMemoryAt(location = '') {
    pendingFileRef.current = null
    setFormError('')
    setNewMemory({ src: '', title: '', note: '', location, mood: '充实', tag: '学习记录' })
    setModal('memory')
  }

  function openMemoryModal() {
    openMemoryAt()
  }

  /** 相机/相册选到的文件统一走这里：压缩后预览，原文件留给上传 */
  async function handlePhotoPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      pendingFileRef.current = file
      const src = await compressImage(file)
      setNewMemory((value) => ({ ...value, src }))
      setFormError('')
    } catch {
      setFormError('照片读取失败，请换一张再试')
    }
    event.target.value = '' // 允许重复选择同一张
  }

  async function importCampusMemory(input: Omit<Memory, 'id'>) {
    if (isReal || !input.demoCandidateId || memories.some(m => m.demoCandidateId === input.demoCandidateId)) return false
    try {
      await createMemory({
        fields: {
          demoCandidateId: input.demoCandidateId,
          src: input.src,
          date: input.date,
          title: input.title,
          note: input.note,
          location: input.location,
          mood: input.mood,
          tag: input.tag,
          source: input.source ?? '校园授权设备',
          device: input.device,
        },
      })
      setToast('这条校园影像已收进相册')
      return true
    } catch (e) {
      setToast(e instanceof ApiClientError ? e.message : '导入失败，请稍后再试')
      return false
    }
  }

  async function submitMemory(event: FormEvent) {
    event.preventDefault()
    setFormError('')
    if (!newMemory.src || !newMemory.title.trim()) return
    if (isReal && !pendingFileRef.current) {
      setFormError('请先选择一张照片')
      return
    }
    const now = new Date()
    const fields = {
      src: newMemory.src,
      date: now.toISOString().slice(0, 10),
      title: newMemory.title.trim(),
      note: newMemory.note.trim() || '这一刻还没有写下文字，留给以后的自己慢慢补充。',
      location: newMemory.location.trim() || '校园日常',
      mood: newMemory.mood,
      tag: newMemory.tag,
      source: '手动上传' as const,
    }
    try {
      await createMemory({ file: pendingFileRef.current, fields })
      setModal(null)
      setToast('这一刻已经收进成长相册')
      navigate('album')
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 409 || e.code === 'VERSION_CONFLICT')) {
        setFormError('数据已被其他操作更新，已为你刷新，请重新提交')
      } else {
        setFormError(e instanceof Error && e.message ? `保存失败：${e.message}` : '保存失败，请稍后再试')
      }
    }
  }

  async function submitGoal(event: FormEvent) {
    event.preventDefault()
    setFormError('')
    if (!newGoal.title.trim()) return
    if (newGoal.kind === 'weekly_count' && (!Number.isInteger(newGoal.target) || newGoal.target < 1)) {
      setFormError('计次目标需要填写大于 0 的每周次数')
      return
    }
    const colors = ['#d97b55', '#6f927c', '#7b87a5']
    try {
      await createGoal({
        title: newGoal.title.trim(),
        category: newGoal.category,
        deadline: newGoal.deadline || '本学期末',
        progress: 0,
        next: newGoal.next.trim() || '写下第一个可以立即开始的小步骤',
        color: colors[goals.length % colors.length],
        kind: newGoal.kind,
        target: newGoal.kind === 'weekly_count' ? newGoal.target : undefined,
        activityLabel: newGoal.kind === 'weekly_count' ? newGoal.category : undefined,
      })
      setNewGoal({ title: '', category: '学习成长', deadline: '', next: '', kind: 'manual', target: 2 })
      setModal(null)
      setToast(newGoal.kind === 'weekly_count' ? '计次目标已创建，进度将由已确认活动重算' : '新目标已放进你的成长时间轴')
    } catch (e) {
      setFormError(e instanceof ApiClientError ? e.message : '保存失败，请稍后再试')
    }
  }

  /** 手动目标仍可推进百分比；计次目标必须先确认一次活动，不能直接加百分比。 */
  async function advanceGoal(id: string) {
    const target = goals.find((g) => g.id === id)
    if (!target) return
    if (target.kind === 'weekly_count') {
      setTrainingConfirm({ goalId: target.id, label: target.activityLabel || '运动' })
      return
    }
    try {
      await updateGoal(id, { progress: Math.min(100, target.progress + 10) })
      setToast('手动目标已推进 10%（计次目标请用活动记录）')
    } catch (e) {
      setToast(e instanceof ApiClientError ? e.message : '更新失败，请刷新后重试')
    }
  }

  /** 本人确认后才写入活动；进度由活动记录重算，失败时不显示成功。 */
  function confirmTraining() {
    if (!trainingConfirm) return
    const goal = goals.find((g) => g.id === trainingConfirm.goalId)
    const label = trainingConfirm.label || goal?.activityLabel || '运动'
    const memory = trainingConfirm.memoryId ? memories.find((item) => item.id === trainingConfirm.memoryId) : undefined
    const before = goal ? goalView(goal, activities.items).count ?? 0 : 0
    const ok = activities.addActivity({
      // 照片补记按「目标 + 日期 + 地点」归并：同一次训练的多张照片只计一次
      activityId: memory
        ? `photo-${trainingConfirm.goalId}-${memory.date}-${memory.location || '未填写'}`
        : `training-${Date.now()}-${newId()}`,
      goalId: trainingConfirm.goalId,
      kind: 'training',
      label: memory ? `${memory.location || label} · ${label}` : label,
      occurredAt: memory ? new Date(`${memory.date}T12:00:00`).toISOString() : new Date().toISOString(),
      source: memory ? 'memory' : 'manual',
      sourceMemoryId: memory?.id,
    })
    setTrainingConfirm(null)
    if (!ok) {
      setToast('未能保存这次活动：同一天同一地点已计过次，或浏览器存储不可用')
      return
    }
    const after = before + 1
    setToast(goal?.target ? `已记录一次${label}：本周 ${Math.min(after, goal.target)}/${goal.target} 次（实际 ${after} 次）` : `已记录一次${label}`)
  }

  function openMemoryEditor(memory: Memory) {
    setFormError('')
    setEditingMemory(memory)
    setMemoryDraft({
      title: memory.title,
      note: memory.note,
      location: memory.location,
      mood: memory.mood,
      tag: memory.tag,
      date: memory.date,
    })
  }

  async function saveMemoryEditor(event: FormEvent) {
    event.preventDefault()
    if (!editingMemory) return
    if (!memoryDraft.title.trim()) {
      setFormError('标题不能为空')
      return
    }
    try {
      await updateMemory(editingMemory.id, {
        title: memoryDraft.title.trim(),
        note: memoryDraft.note,
        location: memoryDraft.location,
        mood: memoryDraft.mood,
        tag: memoryDraft.tag,
        date: memoryDraft.date,
      })
      setEditingMemory(null)
      setSelectedMemory(null)
      setToast('记忆修改已保存')
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 409 || e.code === 'VERSION_CONFLICT')) {
        setFormError('该记录已被其他操作更新，已为你刷新，请重新编辑')
      } else {
        setFormError(e instanceof ApiClientError ? e.message : '保存失败，请稍后再试')
      }
    }
  }

  function openGoalEditor(goal: Goal) {
    setFormError('')
    setEditingGoal(goal)
    setGoalDraft({
      title: goal.title,
      category: goal.category,
      deadline: goal.deadline,
      next: goal.next,
      color: goal.color,
      progress: goal.progress,
    })
  }

  async function saveGoalEditor(event: FormEvent) {
    event.preventDefault()
    if (!editingGoal) return
    if (!goalDraft.title.trim()) {
      setFormError('目标名称不能为空')
      return
    }
    try {
      await updateGoal(editingGoal.id, {
        title: goalDraft.title.trim(),
        category: goalDraft.category,
        deadline: goalDraft.deadline,
        next: goalDraft.next,
        color: goalDraft.color,
        progress: Math.min(100, Math.max(0, Math.round(goalDraft.progress))),
      })
      setEditingGoal(null)
      setToast('目标修改已保存')
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 409 || e.code === 'VERSION_CONFLICT')) {
        setFormError('该记录已被其他操作更新，已为你刷新，请重新编辑')
      } else {
        setFormError(e instanceof ApiClientError ? e.message : '保存失败，请稍后再试')
      }
    }
  }

  function requestDelete(kind: 'memory' | 'goal', id: string) {
    setConfirmDelete({ kind, id })
  }

  async function confirmDeleteNow() {
    if (!confirmDelete) return
    try {
      if (confirmDelete.kind === 'memory') {
        await removeMemory(confirmDelete.id)
        setSelectedMemory(null)
        setToast('这条记忆已删除')
      } else {
        await deleteGoal(confirmDelete.id)
        setToast('目标已删除')
      }
      setConfirmDelete(null)
    } catch (e) {
      setToast(e instanceof ApiClientError ? e.message : '删除失败，请稍后再试')
      setConfirmDelete(null)
    }
  }

  /**
   * harness（运行外壳）层：把「模型」和「用户本人的真实数据」接起来。
   * 模型负责思考与表达，我们负责：注入上下文、管理会话、标注模型来源、处理失败。
   * 这正是老师说的「大模型 LLM + harness = agent 智能体」在网页端的落地。
   */
  function buildSystemPrompt(): string {
    const recent = sortedMemories.slice(0, 12)
    const memoryLines = recent.map((m) =>
      `- ${m.date}「${m.title}」地点：${m.location || '未填写'}，心情：${m.mood || '未填写'}，分类：${m.tag || '未分类'}，随记：${(m.note || '').slice(0, 200)}`,
    )
    const goalLines = goals.map((g) =>
      `- 「${g.title}」进度 ${g.progress}%，截止：${g.deadline || '未设定'}，下一步：${g.next || '未填写'}`,
    )
    return [
      '你是「留迹」——一款校园成长记录应用内置的伙伴型助手。请始终用温和、具体、中文的口吻回答。',
      '严格依据下面这位用户本人的记录回答，不要编造他档案里不存在的事实。',
      '如果记录不足以回答，就坦诚说明并给出温和的下一步建议，不要臆测。',
      '回答控制在 300 字以内，可以分点，让用户能核对到你引用了哪条记录。',
      '',
      '【这位用户近期影像与经历】',
      memoryLines.length ? memoryLines.join('\n') : '（暂无记录）',
      '',
      '【这位用户的成长目标】',
      goalLines.length ? goalLines.join('\n') : '（暂无目标）',
      '',
      `统计：共 ${memories.length} 条影像记录、${goals.length} 个目标。`,
    ].join('\n')
  }

  async function askAssistant(question: string) {
    const text = question.trim()
    if (!text || thinking) return
    setMessages((items) => [...items, { role: 'user', text }])
    setChatInput('')
    if (!aiStatus?.configured) {
      const recent = sortedMemories.slice(0, 3).map(m => m.date + ' ' + m.title)
      const next = goals.filter(g => g.progress < 100).slice(0, 3).map(g => g.title + '：' + (g.next || '待补充下一步'))
      const summary = text.includes('下周') ? next : recent
      const tip = /下周|回顾|状态/.test(text) ? (summary.join('\n') || '还没有相关记录。') : '请在「我的」检查 AI 服务。'
      setMessages(items => [...items, { role:'assistant', text:'本地资料摘录（未调用 AI）\n' + tip }])
      return
    }
    setThinking(true)

    // 会话历史只保留本人这一轮对话，系统提示词每次按最新档案重建
    const turns: ChatTurn[] = [
      { role: 'system', content: buildSystemPrompt() },
      ...chatHistory.slice(-12),
      { role: 'user', content: text },
    ]

    try {
      const { reply, model } = await chatWithAi(turns)
      setMessages((items) => [...items, { role: 'assistant', text: `${reply}\n\n—— 由 ${model} 生成` }])
      const newTurns: ChatTurn[] = [
        { role: 'user', content: text },
        { role: 'assistant', content: reply },
      ]
      setChatHistory((prev) => [...prev, ...newTurns].slice(-20))
      setAiStatus((prev) => (prev ? { ...prev, ok: true, configured: true } : prev))
    } catch (e) {
      const err = e as AiClientError
      const tip =
        err.code === 'AI_NOT_CONFIGURED'
          ? '还没有接入 AI 服务。请到「我的 → AI 服务设置」填写代理地址；老师给的免费方案是 Cloudflare Worker + 智谱免费模型，配置步骤见项目 README。'
          : `AI 服务暂时不可用（${err.code}）：${err.message}`
      setMessages((items) => [...items, { role: 'assistant', text: tip }])
      setAiStatus((prev) => (prev ? { ...prev, ok: false, reason: err.message } : prev))
    } finally {
      setThinking(false)
    }
  }

  function exportArchive() {
    const content = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>留迹 · 个人成长档案</title><style>body{max-width:900px;margin:40px auto;padding:0 24px;color:#273b32;font:16px/1.8 system-ui,sans-serif;background:#f7f5ef}h1{font-family:serif;font-size:42px}section{margin:32px 0;padding:24px;background:white;border:1px solid #e5e2d8;border-radius:18px}.memory{display:grid;grid-template-columns:180px 1fr;gap:20px;margin:20px 0}img{width:180px;height:130px;object-fit:cover;border-radius:12px}.meta{color:#78827c;font-size:13px}.bar{height:8px;background:#eee;border-radius:9px;overflow:hidden}.bar i{display:block;height:100%;background:#6f927c}@media(max-width:600px){.memory{grid-template-columns:1fr}img{width:100%;height:220px}}</style></head><body><p>LIUJI · PERSONAL GROWTH ARCHIVE</p><h1>留迹 · 个人成长档案</h1><p>导出时间：${escapeHtml(new Date().toLocaleString('zh-CN'))}</p><section><h2>成长目标</h2>${goals.map((goal) => `<article><h3>${escapeHtml(goal.title)}</h3><p class="meta">${escapeHtml(goal.category)} · ${escapeHtml(goal.deadline)} · ${goal.progress}%</p><div class="bar"><i style="width:${goal.progress}%"></i></div><p>下一步：${escapeHtml(goal.next)}</p></article>`).join('')}</section><section><h2>影像与经历</h2>${sortedMemories.map((memory) => `<article class="memory"><img src="${memory.src}" alt="${escapeHtml(memory.title)}"><div><p class="meta">${memory.date} · ${escapeHtml(memory.location)} · ${escapeHtml(memory.mood)}</p><h3>${escapeHtml(memory.title)}</h3><p>${escapeHtml(memory.note)}</p><p class="meta"># ${escapeHtml(memory.tag)}</p></div></article>`).join('')}</section><p>由「留迹」Demo 导出 · 数据来源为当前浏览器本地记录</p></body></html>`
    const url = URL.createObjectURL(new Blob([content], { type: 'text/html;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = '留迹-个人成长档案.html'
    link.click()
    URL.revokeObjectURL(url)
    setToast('成长档案已导出，可用浏览器打开或打印')
  }

  if (authStatus === 'loading') {
    return (
      <div className="auth-loading">
        <Loader2 size={28} />
        <span>正在恢复登录状态…</span>
      </div>
    )
  }

  if (authStatus === 'guest' && !guestChosen) {
    return <AuthGate onGuest={() => setGuestChosen(true)} />
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => navigate('today')} aria-label="返回今日留迹">
          <span className="brand-mark"><Aperture size={25} strokeWidth={1.7} /></span>
          <span><strong>留迹</strong><small>LIUJI ARCHIVE</small></span>
        </button>
        <div className="sidebar-caption">我的校园成长档案</div>
        <nav className="side-nav" aria-label="主要导航">
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => navigate(item.id)}>
                <Icon size={19} strokeWidth={1.8} />
                <span>{item.label}<small>{item.sub}</small></span>
                {page === item.id && <span className="nav-dot" />}
              </button>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={18} />
            {isReal ? (
              <span>演示服务已同步<small>数据保存在本机演示后端</small></span>
            ) : isLocal ? (
              <span>本机账号数据<small>只保存在当前浏览器，按账号隔离</small></span>
            ) : (
              <span>本地演示数据<small>只保存在当前浏览器</small></span>
            )}
          </div>
          <div className="profile-card">
            <div className="avatar">{isReal || isLocal ? (user?.displayName.slice(0, 1) || '我') : '林'}</div>
            <div>
              <strong>{isReal || isLocal ? user?.displayName : '访客体验'}</strong>
              <small>
                {isReal
                  ? user?.role === 'school_admin'
                    ? '校方管理员账号'
                    : '已登录账号'
                  : isLocal
                    ? '本机账号 · 仅本浏览器'
                    : '软件工程 · 2025 级'}
              </small>
            </div>
            <ChevronRight size={16} />
          </div>
          <button
            className="account-switch"
            onClick={() => {
              if (isReal || isLocal) {
                void logout()
                setGuestChosen(false)
              } else {
                setGuestChosen(false)
              }
            }}
          >
            <LogOut size={15} />
            {isReal ? '退出登录' : isLocal ? '退出本机账号' : '切换账号'}
          </button>
        </div>
      </aside>

      <header className="mobile-header">
        <button className="brand" onClick={() => navigate('today')}><span className="brand-mark"><Aperture size={22} /></span><strong>留迹</strong></button>
        <div className="mobile-head-actions">
          <button className="mobile-more" onClick={() => setMoreOpen(true)} aria-label="打开全部功能"><Menu size={19} /></button>
          <button className="mobile-add" onClick={openMemoryModal} aria-label="记录今天"><Plus size={20} /></button>
        </div>
      </header>

      <main className="main-content">
        <div className="topbar">
          <div className="semester">
            <span className="live-dot" />
            个人档案 · {isReal ? '服务端账号档案（演示后端）' : isLocal ? '本机账号档案' : '访客演示档案'}
          </div>
          <button className="archive-button" onClick={exportArchive}><Download size={16} />导出成长档案</button>
        </div>

        <header className="page-heading">
          <div>
            <span className="section-kicker">{pageTitles[page].eyebrow}</span>
            <h1>{pageTitles[page].title}</h1>
            <p>{pageTitles[page].description}</p>
          </div>
          <button className="primary-button heading-action" onClick={openMemoryModal}><Plus size={18} />记录今天</button>
        </header>

        {(() => {
          const needMemory = page === 'today' || page === 'album' || page === 'review' || page === 'cocreate'
          const needGoal = page === 'today' || page === 'goals' || page === 'review'
          const isLoading =
            (needMemory && memoryStatus === 'loading') ||
            (needGoal && goalStatus === 'loading')
          const failed =
            (needMemory && memoryStatus === 'error') ||
            (needGoal && goalStatus === 'error')
          if (isLoading) {
            return (
              <div className="data-state">
                <Loader2 size={26} className="spin" />
                <span>正在从后端加载你的成长档案…</span>
              </div>
            )
          }
          if (failed) {
            return (
              <div className="data-state">
                <CloudOff size={26} />
                <span>{memoryError || goalError || '数据加载失败'}</span>
                <button
                  className="retry"
                  onClick={() => {
                    void reloadMemories()
                    void reloadGoals()
                  }}
                >
                  重新加载
                </button>
              </div>
            )
          }
          return null
        })()}

        {page === 'today' && (
          <div className="page-enter">
            <section className="home-candidate paper-card">
              {showDemoCandidates && pending[0] ? (
                <div className="home-candidate-media"><img src={pending[0].src} alt={pending[0].title} /></div>
              ) : (
                <div className="home-candidate-media empty"><ShieldCheck size={24} /></div>
              )}
              <div className="home-candidate-copy">
                <span className="section-kicker">AUTHORIZED CAMPUS MEMORY</span>
                <h2>
                  {isReal
                    ? '查看本人待确认的校园影像'
                    : isLocal
                      ? '本机账号还没有候选影像'
                      : pending.length ? `有 ${pending.length} 张照片等你确认` : '待确认的校园影像已处理完'}
                </h2>
                <p>
                  {isReal
                    ? '真实账号的候选影像来自账号授权，请在收件箱逐张确认或忽略。'
                    : isLocal
                      ? '本机账号不读取演示候选；接入校园设备或改用服务端账号后，候选照片会出现在这里。'
                      : pending[0]
                        ? <>最新一张来自 <strong>{pending[0].device}</strong>，{formatDate(pending[0].date)} {pending[0].time} 拍摄于{pending[0].location}。确认后才进入相册，可再补随记。</>
                        : '收藏或忽略后会实时更新，刷新页面仍保持一致。'}
                </p>
                <span className="home-candidate-source">
                  {isReal ? '来源：账号授权' : isLocal ? '来源：未接入' : '来源：模拟设备（演示数据）'}
                  {showDemoCandidates && pending.length ? ` · 待确认 ${pending.length} 张` : ''}
                </span>
              </div>
              <button className="secondary-button" onClick={() => navigate(isLocal ? 'explore' : 'inbox')}>{isLocal ? '查看影像接入' : '进入待确认'}<ArrowRight size={15} /></button>
            </section>

            <section className="stats-row">
              <article><span className="stat-icon peach"><Images size={19} /></span><div><strong>{memories.length}</strong><span>珍藏瞬间</span></div><small>持续累积中</small></article>
              <article><span className="stat-icon green"><Flag size={19} /></span><div><strong>{goals.length - completedGoals}</strong><span>进行中的目标</span></div><small>{completedGoals} 个已完成</small></article>
              <article><span className="stat-icon blue"><TrendingUp size={19} /></span><div><strong>{averageProgress}%</strong><span>平均目标进度</span></div><small>每一点都算数</small></article>
            </section>

            <TodayCheckIn
              activities={activities.items}
              weeklyGoal={weeklyTrainingGoal}
              onAdd={activities.addActivity}
              onRemove={activities.removeActivity}
              notify={setToast}
            />

            <section className="today-grid">
              <article className="capture-card">
                <img src={sortedMemories[0]?.src || demoImage('/images/study.jpg')} alt="最近的校园记录" />
                <div className="capture-overlay" />
                <div className="capture-top"><span><Camera size={15} />今日留迹</span><span>{formatDate(sortedMemories[0]?.date || localDay())}</span></div>
                <div className="capture-content">
                  <span className="handwritten">A day worth remembering</span>
                  <h2>{sortedMemories[0]?.title || '写下今天的第一个故事'}</h2>
                  <p>{sortedMemories[0]?.note || '从一张照片和一句话开始。'}</p>
                  <button className="light-button" onClick={openMemoryModal}><ImagePlus size={17} />留下此刻<ArrowRight size={17} /></button>
                </div>
              </article>

              <article className="week-card paper-card">
                <div className="card-title-row"><div><span className="section-kicker">THIS WEEK</span><h3>近 7 天记录</h3></div><span className="soft-badge">本地回顾</span></div>
                <p className="muted-copy">近 7 天共记录 {days.reduce((sum, d) => sum + d.count, 0)} 段经历。</p>
                <div className="week-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={days} margin={{ top: 12, right: 0, left: 0, bottom: 0 }}>
                      <defs><linearGradient id="weekFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#829d88" stopOpacity={0.35} /><stop offset="100%" stopColor="#829d88" stopOpacity={0.02} /></linearGradient></defs>
                      <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: '#91988f', fontSize: 11 }} dy={8} />
                      <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e7e4dc', fontSize: 12 }} cursor={{ stroke: '#c8d1c9' }} />
                      <Area type="monotone" name="记录数" dataKey="count" stroke="#6f8f78" strokeWidth={2.5} fill="url(#weekFill)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="week-keywords"><span>按记录日期统计，每条计一次</span></div>
              </article>
            </section>

            <section className="home-lower-grid">
              <article className="paper-card recent-card">
                <div className="card-title-row"><div><span className="section-kicker">RECENT MOMENTS</span><h3>最近留下的瞬间</h3></div><button className="text-button" onClick={() => navigate('album')}>全部照片<ArrowUpRight size={16} /></button></div>
                <div className="recent-list">
                  {sortedMemories.slice(0, 3).map((memory) => (
                    <button key={memory.id} className="recent-item" onClick={() => setSelectedMemory(memory)}>
                      <img src={memory.src} alt="" />
                      <span className="recent-copy"><small>{formatDate(memory.date)} · {memory.location}</small><strong>{memory.title}</strong><span>{memory.tag} · {memory.mood}</span></span>
                      <ChevronRight size={18} />
                    </button>
                  ))}
                </div>
              </article>

              <article className="paper-card comparison-card">
                <div className="card-title-row"><div><span className="section-kicker">THEN & NOW</span><h3>成长对照</h3></div><BookOpen size={20} /></div>
                <div className="comparison-images">
                  <div><img src={demoImage('/images/study.jpg')} alt="开始时的学习记录" /><span>那时的我</span></div>
                  <div><img src={sortedMemories[0]?.src || demoImage('/images/project.jpg')} alt="现在的项目记录" /><span>现在的我</span></div>
                </div>
                <p>从一起拆解难题，到亲手做出第一版。<strong>变化不在一瞬间，而一直被记录着。</strong></p>
              </article>
            </section>
          </div>
        )}

        {page === 'album' && (
          <section className="page-enter album-section">
            <div className="album-toolbar paper-card">
              <label className="search-box"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索地点、经历或一句随记…" /><kbd>{filteredMemories.length} 条</kbd></label>
              <div className="filter-chips">{tags.map((tag) => <button key={tag} className={filter === tag ? 'active' : ''} onClick={() => setFilter(tag)}>{tag}</button>)}</div>
            </div>
            {filteredMemories.length ? (
              <div className="memory-grid">
                {filteredMemories.map((memory, index) => (
                  <button className={`memory-card ${index % 3 === 0 ? 'memory-tall' : ''}`} key={memory.id} onClick={() => setSelectedMemory(memory)}>
                    <div className="memory-image"><img src={memory.src} alt={memory.title} /><span className="mood-chip">{memory.mood}</span><span className="memory-number">NO.{String(index + 1).padStart(2, '0')}</span></div>
                    <div className="memory-copy"><div className="memory-meta"><CalendarDays size={14} />{formatDate(memory.date)}<span>·</span><MapPin size={14} />{memory.location}</div><h3>{memory.title}</h3><p>{memory.note}</p><div className="memory-card-labels"><span className="tag-label"># {memory.tag}</span>{memory.source === '校园授权设备' && <span className="source-label"><Camera size={11} />校园授权影像</span>}</div></div>
                  </button>
                ))}
                <button className="add-memory-card" onClick={openMemoryModal}><span><Plus size={25} /></span><strong>收藏新的瞬间</strong><small>照片与文字，都是成长的证据</small></button>
              </div>
            ) : (
              <div className="empty-state paper-card"><Search size={30} /><h3>没有找到相关记录</h3><p>换一个关键词，或者清除当前筛选。</p><button className="secondary-button" onClick={() => { setQuery(''); setFilter('全部') }}>查看全部记录</button></div>
            )}
          </section>
        )}

        {page === 'goals' && (
          <section className="page-enter goals-section">
            <div className="goal-overview paper-card">
              <div><span className="section-kicker">PROGRESS OVERVIEW</span><h2>不必一步很远，<br />只要一直向前。</h2><p>目前共记录 {goals.length} 个目标，平均完成度 {averageProgress}%。</p></div>
              <div className="progress-ring" style={{ background: `conic-gradient(#6f8f78 ${averageProgress * 3.6}deg, #e8ebe4 0deg)` }}><div><strong>{averageProgress}%</strong><span>整体进度</span></div></div>
              <button className="primary-button" onClick={() => setModal('goal')}><Plus size={18} />新建目标</button>
            </div>
            <div className="goal-grid">
              {goalViews.map(({ goal, progress, counted, count, target }, index) => (
                <article className="goal-card paper-card" key={goal.id}>
                  <div className="goal-card-top"><span className="goal-index">0{index + 1}</span><span className="goal-category" style={{ color: goal.color, background: `${goal.color}16` }}>{goal.category}</span></div>
                  <h3>{goal.title}</h3>
                  <div className="goal-deadline"><Flag size={15} />目标时间 · {goal.deadline}</div>
                  <div className="goal-progress-label"><span>{counted ? `本周${goal.activityLabel || '活动'}` : '当前进度'}</span><strong>{counted ? `${count}/${target} 次` : `${progress}%`}</strong></div>
                  <div className="goal-progress"><span style={{ width: `${progress}%`, background: goal.color }} /></div>
                  <p className="goal-kind-note">{counted ? '按本周已确认活动去重计次；超额仍显示实际次数，进度封顶 100%。' : '手动目标，按本人判断推进百分比。'}</p>
                  <div className="next-step"><span>下一步</span><p>{goal.next}</p></div>
                  <button className="goal-action" onClick={() => advanceGoal(goal.id)} disabled={!counted && progress >= 100}>{!counted && progress >= 100 ? <><Check size={17} />目标已完成</> : counted ? <>记录一次{goal.activityLabel || '活动'}<ArrowRight size={16} /></> : <>手动推进 +10%<ArrowRight size={16} /></>}</button>
                  <div className="goal-card-actions">
                    <button className="goal-edit" onClick={() => openGoalEditor(goal)}>编辑目标</button>
                    <button className="goal-delete" onClick={() => requestDelete('goal', goal.id)}>删除目标</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {page === 'review' && <ReviewPage memories={sortedMemories} goals={goals} activities={activities.items} onRemoveActivity={activities.removeActivity} notify={setToast} onExport={exportArchive} aiConfigured={Boolean(aiStatus?.configured)} aiLabel={aiStatus?.configured ? `${aiStatus.textModel || '大模型'} 已接入` : 'AI 未配置'} />}

        {page === 'cocreate' && <ClassCoCreatePage memories={sortedMemories} onExport={exportArchive} notify={setToast} />}

        {page === 'inbox' && (isReal ? <InboxPage isGuest={false} onMemoryChanged={reloadMemories} /> :
          <CampusSources memories={memories} onImportMemory={importCampusMemory} notify={setToast} />)}
        {page === 'explore' && <ExplorePage mode={mode} memories={sortedMemories} onImportMemory={importCampusMemory} onAddMemory={openMemoryAt} notify={setToast} />}
        {page === 'profile' && <ProfilePage memories={memories} goals={goals} onExport={exportArchive} notify={setToast} onSwitchAccount={() => { void logout(); setGuestChosen(false) }} />}

        <footer className="app-footer"><span>留迹 LIUJI · 让每一段成长有迹可循</span><span>校园影像授权共享交互 Demo · 实际设备与云端能力以接入状态为准</span></footer>
      </main>

      <AssistantFab
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        messages={messages}
        thinking={thinking}
        input={chatInput}
        onInput={setChatInput}
        onSend={askAssistant}
        aiConfigured={Boolean(aiStatus?.configured)}
        aiLabel={aiStatus?.configured ? `${aiStatus.textModel || '大模型'} 已接入` : 'AI 未配置'}
      />

      <nav className="mobile-nav" aria-label="移动端导航">{mobileNav.map((item) => { const Icon = item.icon; return <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => { if (item.id === 'assistant') setAssistantOpen(true); else navigate(item.id) }}><Icon size={20} /><span>{item.label}</span></button> })}</nav>

      {modal === 'memory' && (
        <Modal title="收藏一个新的瞬间" subtitle="不需要特别，真实发生过的日常就值得留下。" onClose={() => setModal(null)}>
          <form className="record-form" onSubmit={submitMemory}>
            <div className={`photo-uploader ${newMemory.src ? 'has-photo' : ''}`}>
              {newMemory.src ? <img src={newMemory.src} alt="待保存的照片预览" /> : <><Camera size={30} /><strong>留下这一刻的照片</strong><span>手机可直接拍照，也可从相册选择</span></>}
            </div>
            <div className="photo-source-row">
              <label className="secondary-button photo-source-btn">
                <Camera size={16} />手机拍照
                <input type="file" accept="image/*" capture="environment" onChange={handlePhotoPick} aria-label="调用手机相机拍照" />
              </label>
              <label className="secondary-button photo-source-btn">
                <ImagePlus size={16} />从相册选择
                <input type="file" accept="image/*" onChange={handlePhotoPick} aria-label="从相册选择照片" />
              </label>
            </div>
            <div className="form-grid"><label className="field full"><span>给这一刻起个名字 *</span><input required value={newMemory.title} onChange={(event) => setNewMemory((value) => ({ ...value, title: event.target.value }))} placeholder="例如：项目终于有了第一版" /></label><label className="field"><span>发生在哪里</span><input value={newMemory.location} onChange={(event) => setNewMemory((value) => ({ ...value, location: event.target.value }))} placeholder="例如：创新实验室" /></label><label className="field"><span>此刻的心情</span><select value={newMemory.mood} onChange={(event) => setNewMemory((value) => ({ ...value, mood: event.target.value }))}><option>充实</option><option>开心</option><option>平静</option><option>投入</option><option>期待</option><option>疲惫</option></select></label><label className="field full"><span>经历分类</span><select value={newMemory.tag} onChange={(event) => setNewMemory((value) => ({ ...value, tag: event.target.value }))}><option>学习记录</option><option>项目实践</option><option>运动健康</option><option>校园生活</option><option>生涯探索</option></select></label><label className="field full"><span>写一句随记</span><textarea rows={4} value={newMemory.note} onChange={(event) => setNewMemory((value) => ({ ...value, note: event.target.value }))} placeholder="今天发生了什么？未来的你会想记住什么？" /></label></div>
            {formError && <p className="form-error">{formError}</p>}
            <button className="primary-button form-submit" type="submit" disabled={!newMemory.src || !newMemory.title.trim() || memorySubmitting}>
              {memorySubmitting ? <Loader2 size={18} className="spin" /> : <Camera size={18} />}
              收进成长相册
            </button>
          </form>
        </Modal>
      )}

      {modal === 'goal' && (
        <Modal title="设定一个成长目标" subtitle="先写得具体一点，再从一个很小的步骤开始。" onClose={() => setModal(null)}>
          <form className="record-form" onSubmit={submitGoal}>
            <div className="form-grid">
              <label className="field full"><span>目标名称 *</span><input required value={newGoal.title} onChange={(event) => setNewGoal((value) => ({ ...value, title: event.target.value }))} placeholder="例如：完成第一次公开汇报" /></label>
              <label className="field"><span>目标类型</span><select value={newGoal.category} onChange={(event) => setNewGoal((value) => ({ ...value, category: event.target.value }))}><option>学习成长</option><option>项目实践</option><option>运动健康</option><option>生涯探索</option></select></label>
              <label className="field"><span>记录方式</span><select value={newGoal.kind} onChange={(event) => setNewGoal((value) => ({ ...value, kind: event.target.value as GoalKind }))}><option value="manual">手动推进百分比</option><option value="weekly_count">每周按次数</option></select></label>
              <label className="field"><span>希望完成的时间</span><input value={newGoal.deadline} onChange={(event) => setNewGoal((value) => ({ ...value, deadline: event.target.value }))} placeholder="例如：1 月 20 日" /></label>
              {newGoal.kind === 'weekly_count' && (
                <label className="field"><span>每周目标次数（次/周）</span><input type="number" min={1} max={14} step={1} value={newGoal.target} onChange={(event) => setNewGoal((value) => ({ ...value, target: Number(event.target.value) }))} /></label>
              )}
              <label className="field full"><span>第一步做什么</span><textarea rows={4} value={newGoal.next} onChange={(event) => setNewGoal((value) => ({ ...value, next: event.target.value }))} placeholder="写一个可以立即开始的行动…" /></label>
            </div>
            <p className="form-hint">{newGoal.kind === 'weekly_count' ? '计次目标由「今日打卡」「照片补记」等已确认活动重算进度，不能直接加百分比。' : '手动目标由你判断进度，适合难以计数的学习或项目任务。'}</p>
            {formError && <p className="form-error">{formError}</p>}
            <button className="primary-button form-submit" type="submit" disabled={!newGoal.title.trim() || goalSubmitting}>{goalSubmitting ? <Loader2 size={18} className="spin" /> : <Flag size={18} />}开始这个目标</button>
          </form>
        </Modal>
      )}

      {selectedMemory && (
        <Modal title={selectedMemory.title} subtitle={`${selectedMemory.date} · ${selectedMemory.location}`} onClose={() => setSelectedMemory(null)} wide>
          <div className="memory-detail"><img src={selectedMemory.src} alt={selectedMemory.title} /><div className="detail-note"><span className="tag-label"># {selectedMemory.tag}</span><p>{selectedMemory.note}</p><div className="detail-mood">当时的心情 <strong>{selectedMemory.mood}</strong></div><div className="detail-actions">
              <button className="secondary-button" onClick={() => openMemoryEditor(selectedMemory)}>编辑这条记忆</button>
              <button className="secondary-button" onClick={() => { setSelectedMemory(null); setAssistantOpen(true) }}><Sparkles size={17} />和留迹聊聊这段经历</button>
              {selectedMemory.tag === '运动健康' && weeklyTrainingGoal && (
                <button className="secondary-button" onClick={() => { const id = selectedMemory.id; setSelectedMemory(null); setTrainingConfirm({ goalId: weeklyTrainingGoal.id, memoryId: id, label: weeklyTrainingGoal.activityLabel || '运动' }) }}>把这天记为一次{weeklyTrainingGoal.activityLabel || '运动'}</button>
              )}
              <button className="danger-button" onClick={() => requestDelete('memory', selectedMemory.id)}>删除这条记忆</button>
            </div></div></div>
        </Modal>
      )}

      {editingMemory && (
        <Modal title="编辑这条记忆" subtitle={isReal ? '保存后会立即同步到后端' : '仅保存在当前浏览器'} onClose={() => setEditingMemory(null)}>
          <form className="record-form" onSubmit={saveMemoryEditor}>
            <div className="form-grid">
              <label className="field full"><span>标题 *</span><input value={memoryDraft.title} onChange={(e) => setMemoryDraft((v) => ({ ...v, title: e.target.value }))} /></label>
              <label className="field"><span>日期</span><input type="date" value={memoryDraft.date} onChange={(e) => setMemoryDraft((v) => ({ ...v, date: e.target.value }))} /></label>
              <label className="field"><span>地点</span><input value={memoryDraft.location} onChange={(e) => setMemoryDraft((v) => ({ ...v, location: e.target.value }))} /></label>
              <label className="field"><span>心情</span><input value={memoryDraft.mood} onChange={(e) => setMemoryDraft((v) => ({ ...v, mood: e.target.value }))} /></label>
              <label className="field"><span>分类</span><input value={memoryDraft.tag} onChange={(e) => setMemoryDraft((v) => ({ ...v, tag: e.target.value }))} /></label>
              <label className="field full"><span>随记</span><textarea rows={4} value={memoryDraft.note} onChange={(e) => setMemoryDraft((v) => ({ ...v, note: e.target.value }))} /></label>
            </div>
            {formError && <p className="form-error">{formError}</p>}
            <button className="primary-button form-submit" type="submit">保存修改</button>
          </form>
        </Modal>
      )}

      {editingGoal && (
        <Modal title="编辑成长目标" onClose={() => setEditingGoal(null)}>
          <form className="record-form" onSubmit={saveGoalEditor}>
            <div className="form-grid">
              <label className="field full"><span>目标名称 *</span><input value={goalDraft.title} onChange={(e) => setGoalDraft((v) => ({ ...v, title: e.target.value }))} /></label>
              <label className="field"><span>类型</span><input value={goalDraft.category} onChange={(e) => setGoalDraft((v) => ({ ...v, category: e.target.value }))} /></label>
              <label className="field"><span>截止时间</span><input value={goalDraft.deadline} onChange={(e) => setGoalDraft((v) => ({ ...v, deadline: e.target.value }))} /></label>
              <label className="field full"><span>下一步</span><input value={goalDraft.next} onChange={(e) => setGoalDraft((v) => ({ ...v, next: e.target.value }))} /></label>
              <label className="field"><span>标记颜色</span><input type="color" value={goalDraft.color || '#365d4b'} onChange={(e) => setGoalDraft((v) => ({ ...v, color: e.target.value }))} /></label>
              {editingGoal.kind === 'weekly_count' ? (
                <p className="form-hint full">这是计次目标，进度由已确认活动重算，不在这里手动改百分比。</p>
              ) : (
                <label className="field full"><span>当前进度 {goalDraft.progress}%</span><input type="range" min={0} max={100} step={1} value={goalDraft.progress} onChange={(e) => setGoalDraft((v) => ({ ...v, progress: Number(e.target.value) }))} /></label>
              )}
            </div>
            {formError && <p className="form-error">{formError}</p>}
            <button className="primary-button form-submit" type="submit">保存修改</button>
          </form>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="请确认删除" onClose={() => setConfirmDelete(null)}>
          <div className="confirm-delete">
            <p>
              {confirmDelete.kind === 'memory'
                ? '删除后这条记忆将从你的成长档案中移除，此操作不可恢复。'
                : '删除后这个目标及其进度将被移除，此操作不可恢复。'}
            </p>
            <div className="confirm-actions">
              <button className="secondary-button" onClick={() => setConfirmDelete(null)}>取消</button>
              <button className="danger-button" onClick={() => void confirmDeleteNow()}>确认删除</button>
            </div>
          </div>
        </Modal>
      )}

      {trainingConfirm && (() => {
        const goal = goals.find((item) => item.id === trainingConfirm.goalId)
        const view = goal ? goalView(goal, activities.items) : null
        const before = view?.count ?? 0
        const target = goal?.target ?? 0
        const beforeProgress = view?.progress ?? 0
        return (
          <Modal title="确认记录一次活动" subtitle="确认前不会修改目标进度；取消不产生任何写入。" onClose={() => setTrainingConfirm(null)}>
            <div className="confirm-delete">
              <dl className="proposal-table">
                <div><dt>目标</dt><dd>{goal?.title || '未命名目标'}</dd></div>
                <div><dt>来源</dt><dd>{trainingConfirm.memoryId ? '本人已收藏的照片记录' : '本人手动记录'}</dd></div>
                <div><dt>本周次数</dt><dd>{before}/{target} → {before + 1}/{target}</dd></div>
                <div><dt>目标进度</dt><dd>{beforeProgress}% → {target > 0 ? Math.min(100, Math.round((100 * (before + 1)) / target)) : 0}%</dd></div>
              </dl>
              <p className="form-hint">同一次训练只计一次；超出目标仍显示实际次数。</p>
              <div className="confirm-actions">
                <button className="secondary-button" onClick={() => setTrainingConfirm(null)}>取消</button>
                <button className="primary-button" onClick={confirmTraining}><Check size={17} />确认记录</button>
              </div>
            </div>
          </Modal>
        )
      })()}

      {moreOpen && (
        <Modal title="全部功能" subtitle="高频入口在底栏，其余模块收在这里。" onClose={() => setMoreOpen(false)}>
          <div className="more-nav-grid">
            {secondaryItems.map((item) => {
              const Icon = item.icon
              return (
                <button key={item.id} onClick={() => { setMoreOpen(false); navigate(item.id) }}>
                  <Icon size={19} /><span>{item.label}</span><small>{item.sub}</small>
                </button>
              )
            })}
          </div>
        </Modal>
      )}

      {toast && <div className="toast"><Check size={17} />{toast}</div>}
    </div>
  )
}
