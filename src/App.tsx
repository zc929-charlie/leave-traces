import CampusSources from './features/CampusSources'
import { newId } from './lib/id'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  CloudOff,
  Flag,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import Trail from './home/Trail'
import { campusPlaces } from './home/campus'
import { localDay } from './lib/demo-tools'
import { Header,labels } from './home/Header'
import CampusMap from './features/CampusMap'
import { readSharing } from './lib/sharing'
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
import type { Line, Proposal } from './lib/guide'
import { chatWithAi, checkAiStatus, type AiStatus } from './lib/ai-client'
import { goalView, useActivities, photoInThisWeek } from './lib/activities'
import { pendingCandidates, useIgnoredCandidates } from './lib/demo-candidates'
import { maybeFireDailyReminder } from './lib/local-notify'
import type { Goal, GoalKind, Memory } from './lib/types'
import './App.css'
import './home/trail.css'

export type Page = 'map' | 'today' | 'album' | 'goals' | 'review' | 'cocreate' | 'inbox' | 'explore' | 'profile'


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

          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
      </section>
    </div>
  )
}

export default function App() {
  const {status,user}=useAuth()
  const [page,setPage]=useState<Page>('today')
  return <Workspace key={status+':'+(user?.id||'')} page={page} setPage={setPage}/>
}

function Workspace({page,setPage}:{page:Page;setPage:(p:Page)=>void}) {
  const { status: authStatus, user, logout } = useAuth()
  const [authOpen,showAuth]=useState(false)
  const [dark,changeTheme]=useState(()=>{
    try{return localStorage.getItem('liuji-appearance')==='dark'}catch{return false}
  })
  function toggleTheme(){
    changeTheme(!dark)
    try{localStorage.setItem('liuji-appearance',dark?'light':'dark')}catch{/* 本次生效 */}
  }
  const isReal = authStatus === 'authenticated'
  const isLocal = authStatus === 'local'
  const mode = isReal ? 'synced' : isLocal ? 'local' : 'guest'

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

  const [modal, setModal] = useState<'memory' | 'goal' | 'checkin' | null>(null)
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
  const [proxyRevision, setProxyRevision] = useState(0)
  useEffect(() => {
    const refresh = () => { setAiStatus(null); setProxyRevision(n => n + 1) }
    window.addEventListener('liuji-proxy-change', refresh)
    return () => window.removeEventListener('liuji-proxy-change', refresh)
  }, [])
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [focusId,setFocusId]=useState('')
  const [jump,setJump]=useState<{photo:Memory;key:number}>()
  const [submission,setSubmission]=useState<Proposal>()
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [trainingConfirm, setTrainingConfirm] = useState<{ goalId: string; memoryId?: string; label?: string } | null>(null)
  const activities = useActivities(mode)
  const ignoredCandidates = useIgnoredCandidates()
  const [newMemory, setNewMemory] = useState({ date: localDay(), src: '', title: '', note: '', location: '', mood: '充实', tag: '学习记录' })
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
  const averageProgress = goalViews.length ? Math.round(goalViews.reduce((sum, view) => sum + view.progress, 0) / goalViews.length) : 0
  const weeklyTrainingGoal = goals.find((goal) => goal.kind === 'weekly_count')
  const [sharing, setSharing] = useState(readSharing)
  const pending = pendingCandidates(memories, ignoredCandidates).filter(p=>sharing.consent&&sharing.scopes[p.location==='体育馆'?'gym':'library'])
  const guest=authStatus==='guest'
  const tags = ['全部', ...Array.from(new Set(memories.map((memory) => memory.tag)))]

  function navigate(next: Page) {
    if(next!=='today')setJump(undefined)
    if(next!=='cocreate')setSubmission(undefined)
    setPage(next)
    setToast('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function openMemoryAt(location = '', date = localDay()) {
    pendingFileRef.current = null
    setFormError('')
    setNewMemory({ date, src: '', title: '', note: '', location, mood: '充实', tag: '学习记录' })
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
    if (!guest || !sharing.consent || !sharing.scopes[input.location==='体育馆'?'gym':'library'] || !input.demoCandidateId || memories.some(m => m.demoCandidateId === input.demoCandidateId)) return false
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
      setToast('已收进相册')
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
    if (!newMemory.date || newMemory.date > localDay()) return setFormError('请选择不晚于今天的日期')
    const fields = {
      src: newMemory.src,
      date: newMemory.date,
      title: newMemory.title.trim(),
      note: newMemory.note.trim(),
      location: newMemory.location.trim(),
      mood: newMemory.mood,
      tag: newMemory.tag,
      source: '手动上传' as const,
    }
    try {
      await createMemory({ file: pendingFileRef.current, fields })
      setModal(null)
      if (page !== 'today' && page !== 'map') navigate('album')
      setToast('已收进相册')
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
    if(memory&&!photoInThisWeek(memory.date)){
      setToast('已补记到 '+memory.date+'，本周进度不变')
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

  // 保留原有 Worker 文字聊天接口。
  function buildSystemPrompt(): string {
    const recent = sortedMemories.slice(0, 12)
    const memoryLines = recent.map((m) =>
      `- ${m.date}「${m.title}」地点：${m.location || '未填写'}，心情：${m.mood || '未填写'}，分类：${m.tag || '未分类'}，随记：${(m.note || '').slice(0, 200)}`,
    )
    const goalLines = goalViews.map(({goal:g,progress}) =>
      `- 「${g.title}」进度 ${progress}%，截止：${g.deadline || '未设定'}，下一步：${g.next || '未填写'}`,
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

  async function legacyChat(lines:Line[],question:string) {
    const result=await chatWithAi([
      {role:'system',content:buildSystemPrompt()},
      ...lines.slice(-12).map(({role,text})=>({role,content:text})),
      {role:'user',content:question}
    ])
    return result.reply
  }

  function openDraft(d:Proposal) {
    setAssistantOpen(false)
    setFormError('')
    if(d.kind==='goal'){
      setNewGoal({title:d.text,category:'学习成长',deadline:'',next:d.step||'',kind:'manual',target:2})
      setModal('goal')
      return
    }
    if(d.kind==='next'){
      const goal=goals.find(g=>g.id===d.id)
      if(!goal)return setToast('目标已不存在')
      openGoalEditor(goal)
      setGoalDraft(v=>({...v,next:d.text}))
      return
    }
    const m=memories.find(m=>m.id===d.id)
    if(!m)return setToast('照片已不存在')
    if(d.kind==='note'){
      openMemoryEditor(m)
      setMemoryDraft(v=>({...v,note:[v.note,d.text].filter(Boolean).join('\n')}))
    }else if(d.kind==='share'){
      setSubmission(d)
      navigate('cocreate')
    }
  }

  function exportArchive() {
    const content = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>留迹 · 个人成长档案</title><style>body{max-width:900px;margin:40px auto;padding:0 24px;color:#273b32;font:16px/1.8 system-ui,sans-serif;background:#f7f5ef}h1{font-family:serif;font-size:42px}section{margin:32px 0;padding:24px;background:white;border:1px solid #e5e2d8;border-radius:18px}.memory{display:grid;grid-template-columns:180px 1fr;gap:20px;margin:20px 0}img{width:180px;height:130px;object-fit:cover;border-radius:12px}.meta{color:#78827c;font-size:13px}.bar{height:8px;background:#eee;border-radius:9px;overflow:hidden}.bar i{display:block;height:100%;background:#6f927c}@media(max-width:600px){.memory{grid-template-columns:1fr}img{width:100%;height:220px}}</style></head><body><p>LIUJI · PERSONAL GROWTH ARCHIVE</p><h1>留迹 · 个人成长档案</h1><p>导出时间：${escapeHtml(new Date().toLocaleString('zh-CN'))}</p><section><h2>成长目标</h2>${goalViews.map(({goal,progress}) => `<article><h3>${escapeHtml(goal.title)}</h3><p class="meta">${escapeHtml(goal.category)} · ${escapeHtml(goal.deadline)} · ${progress}%</p><div class="bar"><i style="width:${progress}%"></i></div><p>下一步：${escapeHtml(goal.next)}</p></article>`).join('')}</section><section><h2>影像与经历</h2>${sortedMemories.map((memory) => `<article class="memory"><img src="${memory.src}" alt="${escapeHtml(memory.title)}"><div><p class="meta">${memory.date} · ${escapeHtml(memory.location)} · ${escapeHtml(memory.mood)}</p><h3>${escapeHtml(memory.title)}</h3><p>${escapeHtml(memory.note)}</p><p class="meta"># ${escapeHtml(memory.tag)}</p></div></article>`).join('')}</section><p>由「留迹」Demo 导出 · 数据来源为当前浏览器本地记录</p></body></html>`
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

  const account=()=>{
    if (guest)showAuth(true)
    else void logout().then(()=>navigate('today'))
  }

  return (
    <div className={'app-shell essential page-'+page} data-theme={dark?'dark':'light'}>
      <Header page={page} go={navigate} count={guest?pending.length:0} guest={guest} local={isLocal}
        name={user?.displayName} account={account} record={openMemoryModal} dark={dark} toggle={toggleTheme}/>
      <main className="main-content">
        {page!=='today' && <div className="sub-heading">
           {page==='map'&&<button className="back-home" onClick={()=>navigate('today')}>返回足迹</button>}
           <h1>{labels[page]}</h1>
           {page==='inbox'&&guest&&<span className="source-demo">模拟设备 · 访客示例</span>}
           {page==='goals'&&<button className="secondary-button" onClick={()=>setModal('checkin')}>今日打卡</button>}
        </div>}
        {(() => {
          const needMemory = page === 'today' || page === 'map' || page === 'album' || page === 'review' || page === 'cocreate'
          const needGoal = page === 'goals' || page === 'review'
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

        {page==='today' && <Trail jump={jump?.photo} key={memories.length+':'+(jump?.key||0)} memories={sortedMemories} guest={guest} show={setSelectedMemory} record={openMemoryAt} manage={()=>navigate('map')}/>}
        {page==='map' && <CampusMap memories={sortedMemories} onAddMemory={openMemoryAt} notify={setToast}/>}
        {modal==='checkin' && <Modal title="今日打卡" onClose={()=>setModal(null)}>
          <TodayCheckIn activities={activities.items} weeklyGoal={weeklyTrainingGoal}
           onAdd={activities.addActivity} onRemove={activities.removeActivity} notify={setToast}/>
        </Modal>}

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
                    <div className="memory-copy"><div className="memory-meta"><CalendarDays size={14} />{formatDate(memory.date)}<span>·</span><MapPin size={14} />{memory.location}</div><h3>{memory.title}</h3><p>{memory.note}</p><div className="memory-card-labels"><span className="tag-label"># {memory.tag}</span>{(memory.source === '校园授权设备' || memory.source === '模拟设备') && <span className="source-label"><Camera size={11} />{memory.source}</span>}</div></div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="empty-state paper-card"><Search size={30} /><h3>没有找到相关记录</h3><p>换一个关键词，或者清除当前筛选。</p><button className="secondary-button" onClick={() => { setQuery(''); setFilter('全部') }}>查看全部记录</button></div>
            )}
          </section>
        )}

        {page === 'goals' && (
          <section className="page-enter goals-section">
            <div className="goal-overview paper-card">
              <div><h2>目标进度</h2><p>目前共记录 {goals.length} 个目标，平均完成度 {averageProgress}%。</p></div>
              <div className="progress-ring" style={{ background: `conic-gradient(#6f8f78 ${averageProgress * 3.6}deg, var(--track) 0deg)` }}><div><strong>{averageProgress}%</strong><span>整体进度</span></div></div>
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

        {page === 'review' && <ReviewPage memories={sortedMemories} goals={goals} activities={activities.items} onRemoveActivity={activities.removeActivity} notify={setToast} onExport={exportArchive} />}

        {page === 'cocreate' && <ClassCoCreatePage draft={submission} dismiss={()=>setSubmission(undefined)} memories={sortedMemories} onExport={exportArchive} notify={setToast} />}

        {page === 'inbox' && (isReal ? <InboxPage isGuest={false} onMemoryChanged={reloadMemories} /> : isLocal ? <p className="empty-state">本机账号未接入校园设备，暂无待确认影像。</p> :
          <CampusSources sharing={sharing} setSharing={setSharing} memories={memories} onImportMemory={importCampusMemory} notify={setToast} />)}
        {page === 'explore' && <ExplorePage mode={mode} memories={sortedMemories} notify={setToast} />}
        {page === 'profile' && <ProfilePage memories={memories} goals={goals} onExport={exportArchive} notify={setToast} onSwitchAccount={account} />}

      </main>

      <AssistantFab
        open={assistantOpen}
        onOpenChange={setAssistantOpen}
        ai={aiStatus}
        records={sortedMemories}
        plans={goalViews.map(({goal:{id,title,deadline,next},progress})=>({id,title,deadline,next,progress}))}
        focus={focusId}
        clearFocus={()=>setFocusId('')}
        fallback={legacyChat}
        settings={()=>{setAssistantOpen(false);navigate('profile')}}
        onDraft={openDraft}
        onPhoto={(m,map)=>{
          setAssistantOpen(false)
          if(map){setJump({photo:m,key:Date.now()});navigate('today')}
          else setSelectedMemory(m)
        }}
      />

      {modal === 'memory' && (
        <Modal title="添加记录" onClose={() => setModal(null)}>
          <form className="record-form" onSubmit={submitMemory}>
            <button type="button" aria-label="选择或更换照片" onClick={event => event.currentTarget.form?.querySelector<HTMLInputElement>('input[aria-label="从相册选择照片"]')?.click()} className={`photo-uploader ${newMemory.src ? 'has-photo' : ''}`}>
              {newMemory.src ? <img src={newMemory.src} alt="待保存的照片预览" /> : <><ImagePlus size={24} /><strong>选择照片</strong></>}
            </button>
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
            <div className="form-grid"><label className="field full"><span>标题 *</span><input required value={newMemory.title} onChange={(event) => setNewMemory((value) => ({ ...value, title: event.target.value }))} placeholder="例如：项目终于有了第一版" /></label><label className="field"><span>日期</span><input type="date" required max={localDay()} value={newMemory.date} onChange={event=>setNewMemory(value=>({...value,date:event.target.value}))}/></label>
            <label className="field"><span>地点</span><datalist id="place-list">{campusPlaces().places.map(p=><option key={p.id} value={p.name}/>)}</datalist><input list="place-list" value={newMemory.location} onChange={(event) => setNewMemory((value) => ({ ...value, location: event.target.value }))} placeholder="选择或输入地点" /></label><label className="field"><span>心情</span><select value={newMemory.mood} onChange={(event) => setNewMemory((value) => ({ ...value, mood: event.target.value }))}><option>充实</option><option>开心</option><option>平静</option><option>投入</option><option>期待</option><option>疲惫</option></select></label><label className="field"><span>分类</span><select value={newMemory.tag} onChange={(event) => setNewMemory((value) => ({ ...value, tag: event.target.value }))}><option>学习记录</option><option>项目实践</option><option>运动健康</option><option>校园生活</option><option>生涯探索</option></select></label><label className="field full"><span>随记</span><textarea rows={2} value={newMemory.note} onChange={(event) => setNewMemory((value) => ({ ...value, note: event.target.value }))} placeholder="选填" /></label></div>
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
              <button className="secondary-button" onClick={() => { setFocusId(selectedMemory.id); setSelectedMemory(null); setAssistantOpen(true) }}><Sparkles size={17} />和留迹聊聊这段经历</button>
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
        const source=memories.find(m=>m.id===trainingConfirm.memoryId)
        const duplicate=source && activities.items.some(a=>a.activityId===`photo-${trainingConfirm.goalId}-${source.date}-${source.location || '未填写'}`)
        const after=before+(!duplicate&&(!source||photoInThisWeek(source.date))?1:0)
        return (
          <Modal title="确认记录一次活动" subtitle="确认前不会修改目标进度；取消不产生任何写入。" onClose={() => setTrainingConfirm(null)}>
            <div className="confirm-delete">
              <dl className="proposal-table">
                <div><dt>目标</dt><dd>{goal?.title || '未命名目标'}</dd></div>
                <div><dt>来源</dt><dd>{trainingConfirm.memoryId ? '本人已收藏的照片记录' : '本人手动记录'}</dd></div>
                <div><dt>本周次数</dt><dd>{before}/{target} → {after}/{target}</dd></div>
                <div><dt>目标进度</dt><dd>{beforeProgress}% → {target > 0 ? Math.min(100, Math.round((100 * after) / target)) : 0}%</dd></div>
              </dl>
              <p className="form-hint">{duplicate?'这次活动已经记录。':source && after===before ? '这张照片不在本周，活动将记录到 '+source.date+'。' : '同一次训练只计一次。'}</p>
              <div className="confirm-actions">
                <button className="secondary-button" onClick={() => setTrainingConfirm(null)}>取消</button>
                <button className="primary-button" disabled={!!duplicate} onClick={confirmTraining}><Check size={17} />确认记录</button>
              </div>
            </div>
          </Modal>
        )
      })()}

      {authOpen && guest && <AuthGate theme={dark?'dark':'light'} onClose={()=>showAuth(false)}/>}
      {toast && <div className="toast"><Check size={17} />{toast}</div>}
    </div>
  )
}
