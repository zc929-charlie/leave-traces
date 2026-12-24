import { demoImage } from '@/lib/demo-tools'
import { useState } from 'react'
import { Archive, BellRing, CalendarClock, FileImage, FileText, Film, Image, Milestone, Plus, Sparkles, Tags, Trash2, Upload } from 'lucide-react'
import { useMilestones } from '../hooks/use-milestones'
import { useTags } from '../hooks/use-tags'
import type { DataMode } from '../hooks/use-memories'
import { DemoTag, FeatureIntro, Toggle, downloadPoster, downloadText } from './shared'
import MemoryFilm from './MemoryFilm'
import type { Memory, Notify } from './shared'

type MediaItem = { id: number; name: string; kind: string; src: string; date: string }

export default function GrowthArchive({ mode, memories, notify }: { mode: DataMode; memories: Memory[]; notify: Notify }) {
  const [mediaFilter, setMediaFilter] = useState('全部')
  const [media, setMedia] = useState<MediaItem[]>([
    { id: 1, name: '第一次项目讨论', kind: '图片', src: demoImage('/images/study.jpg'), date: '2026-12-08' },
    { id: 2, name: '演示录屏片段', kind: '短视频', src: '', date: '2026-12-09' },
    { id: 3, name: '初版页面截图', kind: '截图', src: demoImage('/images/project.jpg'), date: '2026-12-10' },
    { id: 4, name: '竞赛报名证明', kind: '证书', src: '', date: '2026-12-06' },
  ])
  const [reminder, setReminder] = useState(true)

  const milestoneStore = useMilestones(mode)
  const { milestones, status: msStatus, error: msError, submitting: msBusy, reload: reloadMs, createMilestone, deleteMilestone } = milestoneStore
  const [milestoneTitle, setMilestoneTitle] = useState('')
  const [milestoneDate, setMilestoneDate] = useState('2026-12-10')
  const [memoryId, setMemoryId] = useState(memories[0]?.id ?? '')

  const tagStore = useTags(mode)
  const { tags, status: tagStatus, error: tagError, submitting: tagBusy, reload: reloadTags, createTag, deleteTag } = tagStore
  const [tagName, setTagName] = useState('')
  const [tagColor, setTagColor] = useState('#2563eb')

  const filteredMedia = mediaFilter === '全部' ? media : media.filter((item) => item.kind === mediaFilter)

  function addMedia(file?: File) {
    if (!file) return
    const kind = file.type.startsWith('video') ? '短视频' : file.type.includes('pdf') ? '证书' : file.name.toLowerCase().includes('screen') ? '截图' : '图片'
    setMedia((items) => [{ id: Date.now(), name: file.name, kind, src: file.type.startsWith('image') || file.type.startsWith('video') ? URL.createObjectURL(file) : '', date: new Date().toISOString().slice(0, 10) }, ...items])
    notify(`${file.name} 已放入影像档案袋`)
  }

  async function addMilestone() {
    if (!milestoneTitle.trim() || msBusy) return
    try {
      await createMilestone({ title: milestoneTitle.trim(), date: milestoneDate, memoryId: memoryId || null })
      setMilestoneTitle('')
      notify('成长里程碑已绑定对应影像')
    } catch {
      notify('里程碑创建失败，请重试')
    }
  }

  async function removeMilestone(id: string) {
    try {
      await deleteMilestone(id)
      notify('里程碑已删除')
    } catch {
      notify('删除失败，请重试')
    }
  }

  async function addTag() {
    if (!tagName.trim() || tagBusy) return
    try {
      await createTag({ name: tagName.trim(), color: tagColor })
      setTagName('')
      notify('标签已创建')
    } catch {
      notify('标签创建失败，可能已存在同名标签')
    }
  }

  async function removeTag(id: string) {
    try {
      await deleteTag(id)
      notify('标签已删除')
    } catch {
      notify('删除失败，请重试')
    }
  }

  function boundMemory(memoryId: string | null) {
    return memories.find((item) => item.id === memoryId)
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="GROWTH ARCHIVE" title="把零散影像，整理成一部成长史。" description="时间轴、档案袋、里程碑与回忆提醒共同保存你的大学轨迹。"><DemoTag>{mode === 'real' ? '云端同步' : '本地保存'}</DemoTag></FeatureIntro>

      <section className="x-paper x-archive-section">
        <div className="x-card-heading"><div><Archive size={20} /><h3>影像档案袋</h3></div><label className="x-upload-button"><Upload size={16} />添加素材<input type="file" accept="image/*,video/*,.pdf" onChange={(event) => addMedia(event.target.files?.[0])} /></label></div>
        <div className="x-filter-row">{['全部', '图片', '短视频', '截图', '证书'].map((kind) => <button key={kind} className={mediaFilter === kind ? 'active' : ''} onClick={() => setMediaFilter(kind)}>{kind}</button>)}</div>
        <div className="x-media-grid">
          {filteredMedia.map((item) => <article key={item.id} className="x-media-item">
            <div className="x-media-preview">
              {item.src && item.kind === '图片' || item.src && item.kind === '截图' ? <img src={item.src} alt={item.name} /> : item.src && item.kind === '短视频' ? <video src={item.src} controls /> : item.kind === '短视频' ? <Film size={31} /> : item.kind === '证书' ? <FileText size={31} /> : <FileImage size={31} />}
              <span>{item.kind}</span>
            </div><strong>{item.name}</strong><small>{item.date}</small>
          </article>)}
        </div>
      </section>

      <MemoryFilm memories={memories} notify={notify} />

      <div className="x-two-columns">
        <section className="x-paper x-milestone-section">
          <div className="x-card-heading"><div><Milestone size={20} /><h3>成长里程碑</h3></div><DemoTag>影像绑定</DemoTag></div>
          <div className="x-milestone-form"><input value={milestoneTitle} onChange={(event) => setMilestoneTitle(event.target.value)} placeholder="例如：第一次获奖、换届或毕业" /><input type="date" value={milestoneDate} onChange={(event) => setMilestoneDate(event.target.value)} /><select value={memoryId} onChange={(event) => setMemoryId(event.target.value)}><option value="">不绑定影像</option>{memories.map((memory) => <option key={memory.id} value={memory.id}>{memory.title}</option>)}</select><button className="primary-button" disabled={!milestoneTitle.trim() || msBusy} onClick={addMilestone}><Plus size={16} />创建节点</button></div>
          {msStatus === 'loading' && <p className="x-archive-state">正在加载里程碑…</p>}
          {msStatus === 'error' && <p className="x-archive-state error">{msError || '加载失败'}<button onClick={reloadMs}>重试</button></p>}
          {msStatus === 'ready' && milestones.length === 0 && <p className="x-archive-state">还没有里程碑，创建第一个节点吧。</p>}
          <div className="x-milestone-list">{milestones.map((item) => {
            const memory = boundMemory(item.memoryId)
            return <article key={item.id}>
              {memory ? <img src={memory.src} alt="" /> : <span className="x-milestone-noimg"><Milestone size={22} /></span>}
              <div><small>{item.date}</small><strong>{item.title}</strong><span>{memory ? `已绑定：${memory.title}` : '未绑定影像'}</span></div>
              <button className="x-icon-danger" aria-label="删除里程碑" onClick={() => removeMilestone(item.id)}><Trash2 size={16} /></button>
            </article>
          })}</div>
        </section>

        <section className="x-paper x-tag-section">
          <div className="x-card-heading"><div><Tags size={20} /><h3>我的标签</h3></div><DemoTag>{tagStatus === 'ready' ? `${tags.length} 个` : '管理'}</DemoTag></div>
          <div className="x-tag-form"><input value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder="新标签名称，例如：竞赛、社团" /><input type="color" value={tagColor} onChange={(event) => setTagColor(event.target.value)} aria-label="标签颜色" /><button className="primary-button" disabled={!tagName.trim() || tagBusy} onClick={addTag}><Plus size={16} />添加</button></div>
          {tagStatus === 'loading' && <p className="x-archive-state">正在加载标签…</p>}
          {tagStatus === 'error' && <p className="x-archive-state error">{tagError || '加载失败'}<button onClick={reloadTags}>重试</button></p>}
          {tagStatus === 'ready' && tags.length === 0 && <p className="x-archive-state">还没有标签，先添加一个分类。</p>}
          <div className="x-tag-list">{tags.map((tag) => <span key={tag.id} className="x-tag-chip" style={{ borderColor: tag.color ?? '#cbd5e1' }}><i style={{ background: tag.color ?? '#94a3b8' }} />{tag.name}<em>{tag.usageCount}</em><button aria-label="删除标签" onClick={() => removeTag(tag.id)}><Trash2 size={13} /></button></span>)}</div>
        </section>
      </div>

      <section className="x-paper x-reminder-section">
        <div className="x-card-heading"><div><BellRing size={20} /><h3>那年今日</h3></div><Toggle checked={reminder} onChange={() => setReminder(!reminder)} label="回忆提醒" /></div>
        <div className="x-memory-reminder"><img src={memories[memories.length - 1]?.src} alt="往年今日影像" /><div><span><CalendarClock size={15} />次年今日提醒</span><h3>去年的今天，你在想象未来。</h3><p>系统将在同一天推送这张影像，并邀请你补上一句“现在的感受”。</p></div></div>
        <p className="x-setting-caption">{reminder ? '回忆提醒已开启 · 每年 12 月 10 日 20:00' : '回忆提醒已关闭'}</p>
      </section>

      <section className="x-paper x-poster-banner"><div><Sparkles size={25} /><span><strong>年度成长回顾海报</strong><small>自动排布年度照片、日期与成长文案，生成可保存的 PNG 海报。</small></span></div><button className="primary-button" onClick={async () => { await downloadPoster(memories); notify('年度成长回顾海报已导出') }}><Image size={17} />一键生成年度海报</button><button className="text-button" onClick={() => { downloadText('留迹-成长时间轴.txt', memories.map((memory) => `${memory.date} ${memory.title}\n${memory.note}`).join('\n\n'), 'text/plain;charset=utf-8'); notify('成长时间轴文字版已导出') }}>导出文字时间轴</button></section>
    </div>
  )
}
