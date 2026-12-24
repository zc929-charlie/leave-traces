import { useMemo, useState } from 'react'
import { Building2, Camera, Check, ChevronRight, Clock3, Download, ImagePlus, Loader2, Map, MapPin, Pencil, Plus, ScanFace, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react'
import { DemoTag, downloadText } from './shared'
import type { Memory, Notify } from './shared'
import { readScoped, writeScoped } from '../lib/storage-scope'
import { ApiClientError, client } from '../lib/api-client'
import { newId } from '../lib/id'

type Place = { id: string; name: string; x: number; y: number; match: string[]; description: string; custom?: boolean }

const CUSTOM_KEY = 'map-places'
const BG_KEY = 'map-bg'
const NAMES_KEY = 'map-names'
const HIDDEN_KEY = 'map-hidden'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = readScoped(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function readCustom(): Place[] {
  try {
    const raw = readScoped(CUSTOM_KEY)
    const list = raw ? JSON.parse(raw) : []
    if (!Array.isArray(list)) return []
    return list
      .filter((item) => item && typeof item.name === 'string')
      .map((item) => ({ id: String(item.id || newId()), name: String(item.name).slice(0, 12), x: Number(item.x) || 30, y: Number(item.y) || 50, match: [String(item.name)], description: '你自己添加的地点', custom: true }))
  } catch {
    return []
  }
}

function readBg(): string {
  try {
    return readScoped(BG_KEY) || ''
  } catch {
    return ''
  }
}

async function compressMap(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = dataUrl
  })
  const max = 1600
  const ratio = Math.min(1, max / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * ratio)
  canvas.height = Math.round(image.height * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}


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
  const [customPlaces, setCustomPlaces] = useState<Place[]>(readCustom)
  const [mapBg, setMapBg] = useState<string>(readBg)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [mapNotice, setMapNotice] = useState('')
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>(() => readJson<Record<string, string>>(NAMES_KEY, {}))
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => readJson<string[]>(HIDDEN_KEY, []))

  // 默认地点允许改名：改了名的地点同时匹配新名字与原有关键词，老照片不会失联
  const allPlaces = useMemo(
    () =>
      [
        ...places
          .filter((place) => !hiddenIds.includes(place.id))
          .map((place) => ({ ...place, name: nameOverrides[place.id] || place.name, match: Array.from(new Set([nameOverrides[place.id] || place.name, ...place.match])) })),
        ...customPlaces,
      ],
    [customPlaces, hiddenIds, nameOverrides],
  )
  const groups = useMemo(
    () =>
      allPlaces
        .map((place) => ({ ...place, memories: memories.filter((memory) => place.match.some((word) => memory.location.includes(word))).sort((a, b) => b.date.localeCompare(a.date)) }))
        // 上传真实地图后，示意插画上的默认点位只在有照片时保留，避免压在真实地图上遮住建筑
        .filter((place) => !mapBg || place.custom || place.memories.length > 0),
    [allPlaces, memories, mapBg],
  )
  const [selectedId, setSelectedId] = useState('library')
  const [showAll, setShowAll] = useState(false)
  const selected = groups.find((place) => place.id === selectedId) || groups[0]
  const litCount = groups.filter((place) => place.memories.length > 0).length
  const percentage = groups.length ? Math.round((litCount / groups.length) * 100) : 0
  const visibleMemories = selected && showAll ? selected.memories : selected ? selected.memories.slice(0, 3) : []

  function persist(next: Place[]) {
    setCustomPlaces(next)
    writeScoped(CUSTOM_KEY, JSON.stringify(next.map((item) => ({ id: item.id, name: item.name, x: item.x, y: item.y }))))
  }

  function saveBg(next: string) {
    setMapBg(next)
    writeScoped(BG_KEY, next)
  }

  function positionFor(index: number) {
    return { x: 14 + (index % 4) * 22, y: 46 + Math.floor(index / 4) * 16 }
  }

  function addPlace() {
    const name = newName.trim().slice(0, 12)
    if (!name) {
      notify('请先填写场所名称')
      return
    }
    if (groups.some((place) => place.name === name)) {
      notify('已经有同名地点了')
      return
    }
    const spot = positionFor(customPlaces.length)
    const newPlaceId = newId()
    persist([...customPlaces, { id: newPlaceId, name, x: spot.x, y: spot.y, match: [name], description: '你自己添加的地点', custom: true }])
    setSelectedId(newPlaceId)
    setAdding(false)
    setNewName('')
    notify(`已添加地点「${name}」，写记录时地点填它即可自动归到这里`)
  }

  function renamePlace() {
    const name = renameValue.trim().slice(0, 12)
    if (!selected || !name) return
    if (selected.custom) {
      persist(customPlaces.map((item) => (item.id === selected.id ? { ...item, name, match: [name] } : item)))
    } else {
      const next = { ...nameOverrides, [selected.id]: name }
      setNameOverrides(next)
      writeScoped(NAMES_KEY, JSON.stringify(next))
    }
    setRenaming(false)
    notify(`已改名为「${name}」，写记录时填新名字也能归到这里`)
  }

  function deletePlace() {
    if (!selected) return
    if (selected.custom) {
      persist(customPlaces.filter((item) => item.id !== selected.id))
    } else {
      const next = Array.from(new Set([...hiddenIds, selected.id]))
      setHiddenIds(next)
      writeScoped(HIDDEN_KEY, JSON.stringify(next))
    }
    setSelectedId('')
    setConfirmDelete(false)
    notify(selected.custom ? '地点已删除，原有照片记录不受影响' : '已隐藏该默认地点，原有照片仍保留')
  }

  function restorePlaces() {
    setHiddenIds([])
    writeScoped(HIDDEN_KEY, JSON.stringify([]))
    setNameOverrides({})
    writeScoped(NAMES_KEY, JSON.stringify({}))
    notify('已恢复所有默认地点与名称')
  }

  async function handleMapUpload(file?: File) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      notify('请选择图片格式的学校地图')
      return
    }
    try {
      const dataUrl = await compressMap(file)
      saveBg(dataUrl)
      setMapNotice('地图已设为底图，正在识别图上的建筑名称…')
      notify('学校地图已上传，开始识别建筑')
      // 上传后直接尝试识别：识别结果会按地图上的真实位置落点
      await recognizePlaces(dataUrl)
    } catch {
      notify('地图读取失败，请换一张图片')
    }
  }

  async function recognizePlaces(image?: string) {
    const source = image || mapBg
    if (!source) {
      setMapNotice('请先上传学校地图，再让 AI 识别地点')
      return
    }
    setAiBusy(true)
    setMapNotice('正在识别地图上的建筑名称，通常需要几秒…')
    try {
      const prompt = '这是一张学校地图。请识别图中所有可辨认的建筑、场所名称（如宿舍、食堂、教学楼、体育馆、门），返回 JSON 数组，元素形如 {"name":"图书馆","x":20,"y":35}。x、y 是该建筑在整张图片中的百分比坐标（0-100，左上角为 0,0），名称保持图上原文，最多 30 个，不要输出任何解释文字。'
      const res = await client.post<{ text: string }>('/ai/vision', { image: source, prompt })
      const match = res.text.match(/\[[\s\S]*\]/)
      if (!match) throw new Error('模型没有返回可解析的地点列表')
      const parsed = JSON.parse(match[0]) as { name?: string; x?: number; y?: number }[]
      const merged = [...customPlaces]
      let added = 0
      parsed.slice(0, 30).forEach((item) => {
        const name = String(item.name || '').trim().slice(0, 12)
        if (!name) return
        if (merged.some((place) => place.name === name)) return
        if (places.some((place) => (nameOverrides[place.id] || place.name) === name)) return
        const spot = positionFor(merged.length)
        merged.push({
          id: newId(),
          name,
          x: Math.min(94, Math.max(3, Number(item.x) || spot.x)),
          y: Math.min(90, Math.max(5, Number(item.y) || spot.y)),
          match: [name],
          description: 'AI 从学校地图识别，可改名或删除',
          custom: true,
        })
        added += 1
      })
      persist(merged)
      setMapNotice(
        added
          ? `已按地图位置识别 ${added} 个建筑：点击任一点位，可在右侧改成本校真实叫法（例如「学生宿舍」改成「博学苑」）。`
          : '这张图上没有识别到新建筑，可手动「添加地点」再改名。',
      )
      notify(added ? `已识别 ${added} 个建筑，可直接改名` : '未识别到新建筑')
    } catch (e) {
      const message = e instanceof ApiClientError ? e.message : '请检查模型配置后重试'
      setMapNotice(`底图已就绪，但自动识别不可用：${message}。可先用「添加地点」手动设置，或在「我的 → AI 模型设置」补上视觉模型后再点「AI 识别地点」。`)
    } finally {
      setAiBusy(false)
    }
  }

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
      <div className="x-card-heading"><div><Map size={20} /><h3>我的校园回忆地图</h3></div><DemoTag>上传地图 · 识别改名</DemoTag></div>
      <div className="x-map-toolbar">
        <button className="secondary-button" onClick={() => { setAdding((value) => !value); setNewName('') }}><Plus size={15} />添加地点</button>
        <label className="secondary-button x-map-upload"><Upload size={15} />上传学校地图<input type="file" accept="image/*" onChange={(event) => { void handleMapUpload(event.target.files?.[0]); event.target.value = '' }} /></label>
        <button className="secondary-button" onClick={() => { void recognizePlaces() }} disabled={aiBusy}>{aiBusy ? <Loader2 size={15} className="spin" /> : <Wand2 size={15} />}{aiBusy ? '识别中…' : 'AI 识别地点'}</button>
        {mapBg && <button className="text-button" onClick={() => { saveBg(''); setMapNotice('已移除底图，识别出的地点与名称仍保留') }}>移除底图</button>}
        {(Object.keys(nameOverrides).length > 0 || hiddenIds.length > 0) && <button className="text-button" onClick={restorePlaces}>恢复默认地点</button>}
      </div>
      {adding && <div className="x-map-add"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="例如：东门咖啡 / 三楼自习区" maxLength={12} /><button className="primary-button" onClick={addPlace}>保存地点</button><button className="text-button" onClick={() => setAdding(false)}>取消</button></div>}
      {mapNotice && <p className="x-map-notice">{mapNotice}</p>}
      <div className="x-explore-progress"><div><span>本学期已点亮 {litCount} / {groups.length} 个地点</span><strong>{percentage}%</strong></div><i><b style={{ width: `${percentage}%` }} /></i><p>{mapBg ? '已使用你上传的学校地图：识别到的点位可以逐个改名，改成本校真实叫法即可。' : '同一地点的照片自动聚合；不同日期留下记录，会逐渐形成完整的地点时间轴。'}</p></div>
      <div className="x-campus-explorer">
        <div className={`x-campus-map x-campus-map-interactive ${mapBg ? 'has-map' : ''}`} aria-label="可点击的校园回忆地图">
          {mapBg && <img className="x-campus-map-bg" src={mapBg} alt="学校地图底图" />}
          <div className="x-map-path path-a" /><div className="x-map-path path-b" />
          <span className="x-map-lake">镜湖</span><span className="x-map-compass">N ↑</span>
          {groups.map((place) => {
            const count = place.memories.length
            return <button key={place.id} className={`${count ? `heat-${Math.min(3, count)}` : 'unlit'} ${selected?.id === place.id ? 'selected' : ''}`} style={{ left: `${place.x}%`, top: `${place.y}%` }} onClick={() => selectPlace(place.id)} aria-label={`${place.name}，${count}条回忆`}><Building2 size={18} /><span>{place.name}</span><strong>{count || '+'}</strong>{count > 0 && <i className="x-place-lit"><Check size={9} /></i>}</button>
          })}
          <div className="x-map-scale">100%</div>
        </div>

        <aside className="x-place-detail" aria-live="polite">
          {selected ? (
            <>
              <div className="x-place-detail-heading"><span>PLACE MEMORY</span><strong className={selected.memories.length ? 'lit' : ''}>{selected.memories.length ? '已点亮' : '待点亮'}</strong></div>
              <div className="x-place-custom-actions">
                {renaming ? (
                  <>
                    <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} maxLength={12} aria-label="新的地点名称" />
                    <button className="text-button" onClick={renamePlace}>保存</button>
                    <button className="text-button" onClick={() => setRenaming(false)}>取消</button>
                  </>
                ) : (
                  <button className="text-button" onClick={() => { setRenameValue(selected.name); setRenaming(true) }}><Pencil size={13} />改成本校叫法</button>
                )}
                {confirmDelete ? (
                  <>
                    <button className="text-button x-danger-text" onClick={deletePlace}>确认{selected.custom ? '删除' : '隐藏'}</button>
                    <button className="text-button" onClick={() => setConfirmDelete(false)}>取消</button>
                  </>
                ) : (
                  <button className="text-button" onClick={() => setConfirmDelete(true)}><Trash2 size={13} />{selected.custom ? '删除地点' : '隐藏地点'}</button>
                )}
              </div>
              {selected.memories.length ? <>
                <div className="x-place-cover"><img src={selected.memories[0].src} alt={`${selected.name}最近回忆`} /><span><Camera size={13} />{selected.memories.length} 条回忆</span></div>
                <h3>{selected.name}</h3><p className="x-place-description">{selected.description}</p>
                <div className="x-place-latest"><small>最近留迹 · {selected.memories[0].date}</small><strong>{selected.memories[0].title}</strong><p>{selected.memories[0].note}</p><span>{selected.memories[0].source === '校园授权设备' ? <ScanFace size={12} /> : <ImagePlus size={12} />}{selected.memories[0].device || selected.memories[0].source || '手动上传'}</span></div>
                <div className="x-place-timeline">{visibleMemories.map((memory) => <article key={memory.id}><Clock3 size={13} /><div><small>{memory.date}</small><strong>{memory.title}</strong></div></article>)}</div>
                {selected.memories.length > 3 && <button className="text-button" onClick={() => setShowAll(!showAll)}>{showAll ? '收起时间轴' : `查看全部 ${selected.memories.length} 条`}<ChevronRight size={13} /></button>}
                <div className="x-place-actions"><button className="primary-button" onClick={() => onAddMemory(selected.name)}><ImagePlus size={15} />在这里补记</button><button className="secondary-button" onClick={exportPlace}><Download size={15} />导出时间轴</button></div>
              </> : <div className="x-place-empty"><Sparkles size={28} /><h3>{selected.name}还没有回忆</h3><p>{selected.description}</p><p>留下第一张照片和一句随记，就能点亮这个地点。</p><button className="primary-button" onClick={() => onAddMemory(selected.name)}><ImagePlus size={15} />留下第一段回忆</button></div>}
            </>
          ) : (
            <div className="x-place-empty"><Wand2 size={28} /><h3>地图已就位</h3><p>还没有识别到地点。点上方「AI 识别地点」从图上提取建筑名称，或手动「添加地点」后改名。</p><button className="primary-button" onClick={() => setAdding(true)}><Plus size={15} />添加第一个地点</button></div>
          )}
        </aside>
      </div>
      <div className="x-map-legend"><span><i className="lit" />有照片即点亮</span><span><i className="unlit" />空白地点待记录</span><span><MapPin size={12} />照片按地点自动聚合</span></div>
    </section>
  )
}
