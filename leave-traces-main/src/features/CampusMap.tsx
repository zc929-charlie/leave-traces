import { useMemo, useState } from 'react'
import { Building2, Camera, Check, ChevronRight, Clock3, Download, ImagePlus, Map, MapPin, ScanFace, Sparkles } from 'lucide-react'
import { DemoTag, downloadText } from './shared'
import type { Memory, Notify } from './shared'

type Place = { id: string; name: string; x: number; y: number; match: string[]; description: string }

const places: Place[] = [
  { id: 'library', name: '图书馆', x: 8, y: 14, match: ['图书馆'], description: '自习、讨论与那些把难题慢慢拆开的时刻。' },
  { id: 'lab', name: '创新实验室', x: 55, y: 10, match: ['创新', '实验'], description: '从第一行代码到第一次项目展示，想法在这里落地。' },
  { id: 'gym', name: '体育馆', x: 16, y: 67, match: ['体育'], description: '运动、汗水，以及忙碌生活里留给自己的时间。' },
  { id: 'path', name: '林荫道', x: 60, y: 60, match: ['林荫'], description: '上下课走过无数次的路，也藏着普通又明亮的一天。' },
  { id: 'square', name: '中心广场', x: 38, y: 36, match: ['广场'], description: '活动、展览与关于未来的第一次想象。' },
  { id: 'teaching', name: '教学楼', x: 73, y: 30, match: ['教学楼', '教室'], description: '课堂、展示和每一个认真听讲的日常。' },
  { id: 'dorm', name: '学生宿舍', x: 5, y: 39, match: ['宿舍', '寝室'], description: '回到自己的小天地，收藏最真实的生活片段。' },
  { id: 'canteen', name: '食堂', x: 73, y: 76, match: ['食堂'], description: '一顿饭、一次闲聊，也是大学生活的组成部分。' },
]

export default function CampusMap({ memories, onAddMemory, notify }: { memories: Memory[]; onAddMemory: (location?: string) => void; notify: Notify }) {
  const groups = useMemo(() => places.map((place) => ({ ...place, memories: memories.filter((memory) => place.match.some((word) => memory.location.includes(word))).sort((a, b) => b.date.localeCompare(a.date)) })), [memories])
  const [selectedId, setSelectedId] = useState('library')
  const [showAll, setShowAll] = useState(false)
  const selected = groups.find((place) => place.id === selectedId) || groups[0]
  const litCount = groups.filter((place) => place.memories.length > 0).length
  const percentage = Math.round((litCount / groups.length) * 100)
  const visibleMemories = showAll ? selected.memories : selected.memories.slice(0, 3)

  function selectPlace(id: string) {
    setSelectedId(id)
    setShowAll(false)
  }

  function exportPlace() {
    if (!selected.memories.length) return
    const content = `留迹 · ${selected.name}回忆时间轴\n\n${selected.memories.map((memory) => `${memory.date}｜${memory.title}\n${memory.note}\n来源：${memory.device || memory.source || '手动上传'}`).join('\n\n')}`
    downloadText(`留迹-${selected.name}回忆时间轴.txt`, content, 'text/plain;charset=utf-8')
    notify(`${selected.name}的回忆时间轴已导出`)
  }

  return (
    <section className="x-paper x-campus-explorer-section">
      <div className="x-card-heading"><div><Map size={20} /><h3>我的校园回忆地图</h3></div><DemoTag>点击建筑查看回忆</DemoTag></div>
      <div className="x-explore-progress"><div><span>本学期已点亮 {litCount} / {groups.length} 个地点</span><strong>{percentage}%</strong></div><i><b style={{ width: `${percentage}%` }} /></i><p>同一地点的照片自动聚合；不同日期留下记录，会逐渐形成完整的地点时间轴。</p></div>
      <div className="x-campus-explorer">
        <div className="x-campus-map x-campus-map-interactive" aria-label="可点击的校园回忆地图">
          <div className="x-map-path path-a" /><div className="x-map-path path-b" />
          <span className="x-map-lake">镜湖</span><span className="x-map-compass">N ↑</span>
          {groups.map((place) => {
            const count = place.memories.length
            return <button key={place.id} className={`${count ? `heat-${Math.min(3, count)}` : 'unlit'} ${selected.id === place.id ? 'selected' : ''}`} style={{ left: `${place.x}%`, top: `${place.y}%` }} onClick={() => selectPlace(place.id)} aria-label={`${place.name}，${count}条回忆`}><Building2 size={18} /><span>{place.name}</span><strong>{count || '+'}</strong>{count > 0 && <i className="x-place-lit"><Check size={9} /></i>}</button>
          })}
          <div className="x-map-scale">100%</div>
        </div>

        <aside className="x-place-detail" aria-live="polite">
          <div className="x-place-detail-heading"><span>PLACE MEMORY</span><strong className={selected.memories.length ? 'lit' : ''}>{selected.memories.length ? '已点亮' : '待点亮'}</strong></div>
          {selected.memories.length ? <>
            <div className="x-place-cover"><img src={selected.memories[0].src} alt={`${selected.name}最近回忆`} /><span><Camera size={13} />{selected.memories.length} 条回忆</span></div>
            <h3>{selected.name}</h3><p className="x-place-description">{selected.description}</p>
            <div className="x-place-latest"><small>最近留迹 · {selected.memories[0].date}</small><strong>{selected.memories[0].title}</strong><p>{selected.memories[0].note}</p><span>{selected.memories[0].source === '校园授权设备' ? <ScanFace size={12} /> : <ImagePlus size={12} />}{selected.memories[0].device || selected.memories[0].source || '手动上传'}</span></div>
            <div className="x-place-timeline">{visibleMemories.map((memory) => <article key={memory.id}><Clock3 size={13} /><div><small>{memory.date}</small><strong>{memory.title}</strong></div></article>)}</div>
            {selected.memories.length > 3 && <button className="text-button" onClick={() => setShowAll(!showAll)}>{showAll ? '收起时间轴' : `查看全部 ${selected.memories.length} 条`}<ChevronRight size={13} /></button>}
            <div className="x-place-actions"><button className="primary-button" onClick={() => onAddMemory(selected.name)}><ImagePlus size={15} />在这里补记</button><button className="secondary-button" onClick={exportPlace}><Download size={15} />导出时间轴</button></div>
          </> : <div className="x-place-empty"><Sparkles size={28} /><h3>{selected.name}还没有回忆</h3><p>{selected.description}</p><p>留下第一张照片和一句随记，就能点亮这个地点。</p><button className="primary-button" onClick={() => onAddMemory(selected.name)}><ImagePlus size={15} />留下第一段回忆</button></div>}
        </aside>
      </div>
      <div className="x-map-legend"><span><i className="lit" />有照片即点亮</span><span><i className="unlit" />空白地点待记录</span><span><MapPin size={12} />照片按地点自动聚合</span></div>
    </section>
  )
}
