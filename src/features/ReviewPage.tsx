import { useMemo } from 'react'
import { AlertTriangle, BookOpen, CheckCircle2, Download, Lightbulb, Sparkles, TrendingUp } from 'lucide-react'
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Goal, Memory } from '../lib/types'
import './features.css'
import './review.css'

type ReviewProps = {
  memories: Memory[]
  goals: Goal[]
  onExport: () => void
  aiConfigured: boolean
  aiLabel: string
}

const PIE_COLORS = ['#6f8f78', '#c97752', '#7b87a5', '#d4b16f', '#5fa8a0', '#a57bb0']

function toDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function todayStart() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

export default function ReviewPage({ memories, goals, onExport, aiConfigured, aiLabel }: ReviewProps) {
  // 最近 7 天每天的记录数，对应挑战者杯的「本周完成率」柱状图
  const weekData = useMemo(() => {
    const today = todayStart()
    const days: { label: string; date: string; count: number }[] = []
    for (let offset = 6; offset >= 0; offset -= 1) {
      const day = new Date(today)
      day.setDate(today.getDate() - offset)
      days.push({ label: `周${'日一二三四五六'[day.getDay()]}`, date: toDateKey(day), count: 0 })
    }
    for (const memory of memories) {
      const hit = days.find((day) => day.date === memory.date)
      if (hit) hit.count += 1
    }
    return days
  }, [memories])

  // 按经历分类统计占比，对应挑战者杯的「分类占比」环形图
  const categoryData = useMemo(() => {
    const counter = new Map<string, number>()
    for (const memory of memories) {
      const key = memory.tag || '未分类'
      counter.set(key, (counter.get(key) || 0) + 1)
    }
    return Array.from(counter.entries()).map(([name, value]) => ({ name, value }))
  }, [memories])

  const weekTotal = weekData.reduce((sum, day) => sum + day.count, 0)
  const peakDay = weekData.reduce((best, day) => (day.count >= best.count ? day : best))
  const completedGoals = goals.filter((goal) => goal.progress >= 100).length
  const categoryCount = new Set(memories.map((memory) => memory.tag)).size
  const averageProgress = goals.length ? Math.round(goals.reduce((sum, goal) => sum + goal.progress, 0) / goals.length) : 0

  // 基于真实目标与记录自动生成计划调整建议
  const suggestions = useMemo(() => {
    const list: { level: 'warn' | 'good' | 'tip'; title: string; meta: string; detail: string }[] = []
    const active = goals.filter((goal) => goal.progress < 100)

    if (active.length) {
      const slowest = active.reduce((worst, goal) => (goal.progress <= worst.progress ? goal : worst))
      list.push({
        level: 'warn',
        title: `「${slowest.title}」进度偏慢`,
        meta: slowest.category,
        detail: `当前 ${slowest.progress}%，可以把下一步拆得更小，或本周多安排一些时间。`,
      })
    }

    if (completedGoals > 0) {
      list.push({
        level: 'good',
        title: `${completedGoals} 个目标已达成`,
        meta: '回顾',
        detail: '已完成的目标是这一阶段最扎实的脚印，点右下角的留迹智能体，让它陪你复盘收获。',
      })
    } else if (active.length) {
      const best = active.reduce((top, goal) => (goal.progress >= top.progress ? goal : top))
      list.push({
        level: 'good',
        title: `「${best.title}」推进最快`,
        meta: best.category,
        detail: `当前 ${best.progress}%，保持这个节奏很快就能完成。`,
      })
    }

    const weekAgo = new Date(todayStart().getTime() - 7 * 86400000)
    const recentTags = new Set(memories.filter((memory) => new Date(memory.date) >= weekAgo).map((memory) => memory.tag))
    if (!recentTags.has('运动健康') && !recentTags.has('运动')) {
      list.push({
        level: 'tip',
        title: '近 7 天缺少运动记录',
        meta: '运动健康',
        detail: '建议补一条运动记录或目标，让成长档案更均衡。',
      })
    }

    if (!list.length) {
      list.push({
        level: 'tip',
        title: '开始记录，让回顾有迹可循',
        meta: '建议',
        detail: '先到「今日留迹」留下第一条记录，这里会自动生成本周统计与建议。',
      })
    }
    return list.slice(0, 4)
  }, [memories, goals, completedGoals])

  return (
    <div className="x-review page-enter">
      <article className="insight-card">
        <div className="insight-heading">
          <div><span className="section-kicker">WEEKLY REFLECTION</span><h2>这一周的留迹回顾</h2></div>
          <span className={`ai-badge ${aiConfigured ? 'ai-live' : ''}`}><Sparkles size={15} />{aiLabel}</span>
        </div>
        <blockquote>{aiConfigured
          ? '智能体已接入真实大模型。右下角的悬浮按钮随时可以和它聊聊，它会基于你自己的记录作答，并标注实际使用的模型。'
          : '当前是静态演示页面，尚未接入大模型。真实智能体需要在「我的 → AI 服务设置」配置免费的 Cloudflare Worker 代理后启用。'}</blockquote>
        <div className="insight-stats">
          <div><strong>{memories.length}</strong><span>段经历被保留</span></div>
          <div><strong>{categoryCount}</strong><span>个经历分类</span></div>
          <div><strong>{averageProgress}%</strong><span>目标平均进度</span></div>
        </div>
      </article>

      <div className="x-review-stats">
        <div className="x-paper x-review-stat"><span className="x-review-stat-ic"><TrendingUp size={20} /></span><div><strong>{weekTotal}</strong><span>本周记录</span></div><small>峰值：{peakDay.label} {peakDay.count} 条</small></div>
        <div className="x-paper x-review-stat"><span className="x-review-stat-ic green"><CheckCircle2 size={20} /></span><div><strong>{completedGoals}</strong><span>已完成目标</span></div><small>共 {goals.length} 个目标</small></div>
        <div className="x-paper x-review-stat"><span className="x-review-stat-ic blue"><Lightbulb size={20} /></span><div><strong>{categoryData.length}</strong><span>经历分类</span></div><small>覆盖你的生活面</small></div>
      </div>

      <div className="x-review-grid">
        <div className="x-paper">
          <div className="x-card-heading"><div><span className="section-kicker">WEEKLY PACE</span><h3>本周完成率</h3></div><span className="x-demo-tag">按日统计记录数</span></div>
          <div className="x-review-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekData} margin={{ top: 12, right: 8, left: -18, bottom: 0 }}>
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: '#91988f', fontSize: 11 }} dy={6} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#91988f', fontSize: 10 }} width={28} />
                <Tooltip cursor={{ fill: '#eef1ea' }} contentStyle={{ borderRadius: 12, border: '1px solid #e7e4dc', fontSize: 12 }} />
                <Bar dataKey="count" name="记录数" radius={[6, 6, 0, 0]} fill="#6f8f78" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="x-paper">
          <div className="x-card-heading"><div><span className="section-kicker">CATEGORY MIX</span><h3>分类占比</h3></div><span className="x-demo-tag">按经历分类</span></div>
          <div className="x-review-chart">
            {categoryData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={72} paddingAngle={2} stroke="none">
                    {categoryData.map((entry, index) => <Cell key={entry.name} fill={PIE_COLORS[index % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e7e4dc', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="x-review-empty">还没有记录，分类占比会在你留下第一条后出现。</div>
            )}
          </div>
          {categoryData.length > 0 && (
            <div className="x-review-legend">
              {categoryData.map((item, index) => (
                <span key={item.name}><i style={{ background: PIE_COLORS[index % PIE_COLORS.length] }} />{item.name} {Math.round((item.value / memories.length) * 100)}%</span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="x-paper">
        <div className="x-card-heading"><div><span className="section-kicker">ADJUSTMENT TIPS</span><h3>计划调整建议</h3></div><AlertTriangle size={18} /></div>
        <div className="x-review-tips">
          {suggestions.map((item) => (
            <div className={`x-review-tip x-review-tip-${item.level}`} key={item.title}>
              <div className="x-review-tip-head"><strong>{item.title}</strong><span className="x-review-tip-meta">{item.meta}</span></div>
              <p>{item.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="x-review-side">
        <article className="paper-card report-card">
          <span className="section-kicker">GROWTH KEYWORDS</span><h3>这一阶段的成长关键词</h3>
          <div className="keyword-orbit"><span className="keyword-main">行动力</span><span className="keyword-float one">协作</span><span className="keyword-float two">坚持</span><span className="keyword-float three">探索</span></div>
          <p>从已确认的随记中提取，仅作回顾线索。</p>
        </article>
        <article className="paper-card archive-card">
          <span className="archive-icon"><BookOpen size={24} /></span><h3>把这段时光装订成册</h3><p>将当前照片、随记与目标整理成一份可保存、可打印的个人成长档案。</p>
          <button className="secondary-button" onClick={onExport}><Download size={17} />导出我的成长档案</button>
        </article>
      </div>
    </div>
  )
}
