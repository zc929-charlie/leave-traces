import { useState } from 'react'
import { Archive, Clapperboard, Dice5, Map, ScanFace } from 'lucide-react'
import GrowthArchive from './GrowthArchive'
import CreationStudio from './CreationStudio'
import MemoryLab from './MemoryLab'
import CampusLife from './CampusLife'
import CampusSources from './CampusSources'
import type { DataMode } from '../hooks/use-memories'
import type { Memory, Notify } from './shared'
import './features.css'

type ExploreTab = 'growth' | 'sources' | 'create' | 'wonder' | 'campus'

const tabs = [
  { id: 'growth' as const, label: '成长档案', icon: Archive },
  { id: 'sources' as const, label: '影像接入', icon: ScanFace },
  { id: 'create' as const, label: '创作导出', icon: Clapperboard },
  { id: 'wonder' as const, label: '回忆巧思', icon: Dice5 },
  { id: 'campus' as const, label: '足迹与身份', icon: Map },
]

type ExploreProps = {
  mode: DataMode
  memories: Memory[]
  onImportMemory: (memory: Omit<Memory, 'id'>) => Promise<boolean>
  onAddMemory: (location?: string) => void
  notify: Notify
}

export default function ExplorePage({ mode, memories, onImportMemory, onAddMemory, notify }: ExploreProps) {
  const [tab, setTab] = useState<ExploreTab>('growth')
  return (
    <div className="x-explore page-enter">
      <nav className="x-explore-tabs" aria-label="记忆探索功能分组">{tabs.map((item) => { const Icon = item.icon; return <button key={item.id} className={tab === item.id ? 'active' : ''} onClick={() => setTab(item.id)}><Icon size={17} /><span>{item.label}</span></button> })}</nav>
      {tab === 'growth' && <GrowthArchive mode={mode} memories={memories} notify={notify} />}
      {tab === 'sources' && (mode === 'guest'
        ? <CampusSources memories={memories} onImportMemory={onImportMemory} notify={notify} />
        : <p>{mode === 'local' ? '本机账号暂不读取演示候选影像。' : '请在「收件箱」处理本人影像。'}模拟照片仅在访客模式提供。</p>)}
      {tab === 'create' && <CreationStudio memories={memories} notify={notify} />}
      {tab === 'wonder' && <MemoryLab memories={memories} notify={notify} />}
      {tab === 'campus' && <CampusLife memories={memories} onAddMemory={onAddMemory} notify={notify} />}
    </div>
  )
}
