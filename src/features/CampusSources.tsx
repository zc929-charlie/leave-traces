import { writeSharing, type Sharing } from '../lib/sharing'
import { candidateStatus, demoCandidates, ignoreCandidate, useIgnoredCandidates } from '@/lib/demo-candidates'
import { useMemo, useRef, useState } from 'react'
import { Building2, Camera, Check, Download, FileKey, Info, Inbox, MapPin, ShieldCheck, X } from 'lucide-react'
import { DemoTag, Toggle, downloadText } from './shared'
import type { Memory, Notify } from './shared'

type DeviceStatus = '演示接入' | '可配置' | '待校方确认'
type Device = { id: string; name: string; place: string; status: DeviceStatus; capability: string; note: string }

const devices: Device[] = [
  { id: 'gate', name: '校门人脸闸机', place: '东门 / 西门', status: '可配置', capability: '人脸核验、授权抓拍', note: '需校方开放原始影像接口' },
  { id: 'library', name: '图书馆影像终端', place: '图书馆入口', status: '演示接入', capability: '本人匹配、照片共享', note: '候选照片以收件箱为准' },
  { id: 'classroom', name: '教学楼 / 教室设备', place: '教学楼', status: '待校方确认', capability: '取决于既有设备', note: '人脸签到不必然提供照片' },
  { id: 'dorm', name: '宿舍门禁终端', place: '学生宿舍', status: '待校方确认', capability: '取决于既有设备', note: '按楼栋独立授权' },
  { id: 'gym', name: '体育馆入口终端', place: '体育馆', status: '演示接入', capability: '授权抓拍、场景归档', note: '适合运动成长记录' },
  { id: 'lab', name: '实验室影像终端', place: '实验楼', status: '待校方确认', capability: '取决于既有设备', note: '仅接入允许拍摄的区域' },
]

const initialCandidates = demoCandidates

export default function CampusSources({ sharing, setSharing, memories, onImportMemory, notify }: { sharing: Sharing; setSharing: (value: Sharing) => void; memories: Memory[]; onImportMemory: (memory: Omit<Memory, 'id'>) => Promise<boolean>; notify: Notify }) {
  const {consent,blur,scopes}=sharing
  function update(patch:Partial<Sharing>){
    const next={...sharing,...patch}
    if(!writeSharing(next)){notify('未能保存授权设置，请检查浏览器存储');return}
    reveal(null)
    setSharing(next)
    notify('授权设置已保存')
  }
  const busy = useRef(false)
  const [revealed, reveal] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const ignored = useIgnoredCandidates()
  const candidates = useMemo(() => initialCandidates.map((p) => ({
    ...p, status: candidateStatus(p, memories, ignored),
  })), [memories, ignored])
  function ignore(id: number) {
    if (busy.current) return
    notify(ignoreCandidate(id) ? '已从待确认列表忽略' : '未能保存，请检查浏览器存储')
  }
  const [filter, setFilter] = useState('待确认')
  const [requestPlace, setRequestPlace] = useState('图书馆')

  const allowed = candidates.filter(p=>p.status!=='待确认'||scopes[p.location==='体育馆'?'gym':'library'])
  const visible = allowed.filter(p=>p.status===filter)
  const counts = {pending:consent?allowed.filter(p=>p.status==='待确认').length:0,saved:allowed.filter(p=>p.status==='已收藏').length}

  async function importPhoto(photo: (typeof candidates)[number]) {
    if (!consent || !scopes[photo.location === '体育馆' ? 'gym' : 'library']) {
      notify('对应地点的影像共享授权未开启')
      return
    }
    if (busy.current || photo.status !== '待确认') return
    busy.current = true
    setSaving(true)
    try {
      await onImportMemory({
      demoCandidateId: photo.id,
      src: photo.src,
      date: photo.date,
      title: photo.title,
      note: '',
      location: photo.location,
      mood: '未填写',
      tag: photo.location === '体育馆' ? '运动健康' : '校园生活',
      source: '模拟设备',
      device: photo.device,
    })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function exportRequest() {
    const content = `留迹 · 校园授权影像接入需求单\n\n申请地点：${requestPlace}\n用途：将学生本人授权影像共享至个人成长档案\n必要接口：影像获取、时间地点元数据、本人匹配结果、删除与撤回接口\n数据边界：本人确认后归档；模糊预览；支持撤回授权和删除个人副本\n说明：人脸识别或签到设备不必然具备照片共享能力，需由学校确认实际设备与接口。\n生成时间：${new Date().toLocaleString('zh-CN')}`
    downloadText(`留迹-${requestPlace}影像接入需求单.txt`, content, 'text/plain;charset=utf-8')
    notify('接入需求单已导出，可交给老师或学校信息化部门')
  }

  return (
    <div className="x-stack">

      <section className="x-paper x-photo-inbox">
        <div className="x-card-heading"><div><Inbox size={20} /><h3>校园影像</h3></div><span className="x-count-badge">{counts.pending} 张待确认</span></div>
        <div className="x-filter-row">{['待确认', '已收藏', '已忽略'].map((item) => <button key={item} className={filter === item ? 'active' : ''} onClick={() => {reveal(null);setFilter(item)}}>{item}</button>)}</div>
        {!consent && <div className="x-empty-inbox"><ShieldCheck size={25} /><strong>校园影像共享已暂停</strong><p>重新开启“接收本人校园影像”后，可以继续处理候选照片。</p></div>}
        {consent && visible.length === 0 && <div className="x-empty-inbox"><Inbox size={25} /><strong>这一组已经整理完了</strong><p>切换到其他状态查看照片。</p></div>}
        {consent && visible.length > 0 && <div className="x-candidate-grid">{visible.map((photo) => <article key={photo.id}>
          <div className={`x-candidate-image ${!blur || revealed===photo.id ? '' : 'privacy-blur'}`}><img src={photo.src} alt={photo.title} />{blur&&<button type='button' className='preview-photo' onClick={()=>reveal(revealed===photo.id?null:photo.id)}>{revealed===photo.id?'收起预览':'查看照片'}</button>}</div>
          <div className="x-candidate-copy"><strong>{photo.title}</strong><p>{photo.device}</p><small>{photo.date} {photo.time} · {photo.location}</small></div>
          {photo.status === '待确认' ? <div className="x-candidate-actions"><button className="primary-button" disabled={saving} onClick={() => importPhoto(photo)}><Check size={15} />收进相册</button><button className="secondary-button" disabled={saving} onClick={() => ignore(photo.id)}><X size={15} />忽略</button></div> : <span className={`x-candidate-state ${photo.status === '已收藏' ? 'saved' : ''}`}>{photo.status === '已收藏' ? <Check size={15} /> : <X size={15} />}{photo.status}</span>}
        </article>)}</div>}

      </section>



      <div className="x-source-layout">
        <section className="x-paper x-device-section">
          <div className="x-card-heading"><div><Camera size={20} /><h3>校园影像来源</h3></div><DemoTag>{devices.filter((item) => item.status === '演示接入').length} 个演示接入</DemoTag></div>
          <p className="x-source-intro">不同学校、不同楼栋的设备能力并不相同。这里展示可配置的接入模型，不代表学校已经开放接口。</p>
          <div className="x-device-list">{devices.map((device) => <article key={device.id}>
            <div className={`x-device-icon ${scopes[device.id] ? 'active' : ''}`}><Building2 size={19} /></div>
            <div className="x-device-copy"><div><strong>{device.name}</strong><span className={`x-device-status ${device.status === '演示接入' ? 'online' : ''}`}>{device.status}</span></div><p><MapPin size={12} />{device.place} · {device.capability}</p><small>{device.status === '演示接入' ? '当前待确认 ' + candidates.filter(p => p.device === (device.id === 'gym' ? '体育馆入口影像终端' : '图书馆入口影像终端') && p.status === '待确认').length + ' 张' : device.note}</small></div>
            <Toggle checked={scopes[device.id]} onChange={() => { update({scopes:{...scopes,[device.id]:!scopes[device.id]}}) }} label={`${device.place}影像共享授权`} />
          </article>)}</div>
        </section>

        <aside className="x-paper x-consent-card">
          <div className="x-card-heading"><div><FileKey size={20} /><h3>我的共享授权</h3></div><DemoTag>访客设置</DemoTag></div>
          <div className="x-permission-row"><div><strong>接收本人校园影像</strong><span>关闭后，待确认照片不会进入相册</span></div><Toggle checked={consent} onChange={() => update({consent:!consent})} label="接收本人校园影像" /></div>
          <div className="x-permission-row"><div><strong>模糊预览</strong><span>只影响候选照片预览</span></div><Toggle checked={blur} onChange={() => update({blur:!blur})} label="模糊预览" /></div>
          <div className="x-rights-list"><p><Check size={14} />只接收匹配到本人的候选影像</p><p><Check size={14} />每张由本人确认后才进入相册</p><p><Check size={14} />保留设备、地点和时间来源</p><p><Check size={14} />支持撤回共享和删除个人副本</p></div>
          <div className="x-retention-note">访客样图仅存当前浏览器<br />校方原始记录周期：以学校制度为准</div>
        </aside>
      </div>

      <section className="x-paper x-access-request">
        <div><Info size={21} /><span><strong>人脸识别设备不等于照片共享接口</strong><p>真正接入需要学校确认设备是否留存图像、是否提供接口，以及学生授权、撤回和删除如何落实。</p></span></div>
        <label>希望接入的地点<select value={requestPlace} onChange={(event) => setRequestPlace(event.target.value)}>{['校门', '图书馆', '教学楼 / 教室', '学生宿舍', '体育馆', '实验室'].map((place) => <option key={place}>{place}</option>)}</select></label>
        <button className="secondary-button" onClick={exportRequest}><Download size={16} />导出接入需求单</button>
      </section>
    </div>
  )
}
