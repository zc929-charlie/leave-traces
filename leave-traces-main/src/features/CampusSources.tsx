import { useMemo, useState } from 'react'
import { Building2, Camera, Check, ChevronRight, Download, FileKey, ImagePlus, Info, Inbox, MapPin, ScanFace, ShieldCheck, X } from 'lucide-react'
import { DemoTag, FeatureIntro, Toggle, downloadText } from './shared'
import type { Memory, Notify } from './shared'

type DeviceStatus = '演示接入' | '可配置' | '待校方确认'
type Device = { id: string; name: string; place: string; status: DeviceStatus; capability: string; note: string }
type Candidate = { id: number; src: string; title: string; location: string; date: string; time: string; device: string; score: string; status: '待确认' | '已收藏' | '已忽略' }

const devices: Device[] = [
  { id: 'gate', name: '校门人脸闸机', place: '东门 / 西门', status: '可配置', capability: '人脸核验、授权抓拍', note: '需校方开放原始影像接口' },
  { id: 'library', name: '图书馆影像终端', place: '图书馆入口', status: '演示接入', capability: '本人匹配、照片共享', note: '当前 2 张演示影像待确认' },
  { id: 'classroom', name: '教学楼 / 教室设备', place: '教学楼', status: '待校方确认', capability: '取决于既有设备', note: '人脸签到不必然提供照片' },
  { id: 'dorm', name: '宿舍门禁终端', place: '学生宿舍', status: '待校方确认', capability: '取决于既有设备', note: '按楼栋独立授权' },
  { id: 'gym', name: '体育馆入口终端', place: '体育馆', status: '可配置', capability: '授权抓拍、场景归档', note: '适合运动成长记录' },
  { id: 'lab', name: '实验室影像终端', place: '实验楼', status: '待校方确认', capability: '取决于既有设备', note: '仅接入允许拍摄的区域' },
]

const initialCandidates: Candidate[] = [
  { id: 1, src: '/images/study.jpg', title: '在图书馆的一次专注讨论', location: '图书馆', date: '2026-12-14', time: '15:42', device: '图书馆入口影像终端', score: '演示匹配 98.2%', status: '待确认' },
  { id: 2, src: '/images/project.jpg', title: '项目讨论结束后的一刻', location: '创新中心', date: '2026-12-14', time: '14:18', device: '图书馆入口影像终端', score: '演示匹配 96.7%', status: '待确认' },
  { id: 3, src: '/images/sport.jpg', title: '今天也留了一点时间给运动', location: '体育馆', date: '2026-12-13', time: '18:06', device: '体育馆入口影像终端', score: '演示匹配 97.4%', status: '待确认' },
]

export default function CampusSources({ onImportMemory, notify }: { onImportMemory: (memory: Omit<Memory, 'id'>) => void; notify: Notify }) {
  const [consent, setConsent] = useState(true)
  const [blur, setBlur] = useState(true)
  const [scopes, setScopes] = useState<Record<string, boolean>>({ gate: false, library: true, classroom: false, dorm: false, gym: true, lab: false })
  const [candidates, setCandidates] = useState(initialCandidates)
  const [filter, setFilter] = useState('待确认')
  const [requestPlace, setRequestPlace] = useState('图书馆')

  const visible = useMemo(() => candidates.filter((item) => item.status === filter), [candidates, filter])
  const counts = useMemo(() => ({ pending: candidates.filter((item) => item.status === '待确认').length, saved: candidates.filter((item) => item.status === '已收藏').length }), [candidates])

  function importPhoto(photo: Candidate) {
    if (!consent || !scopes[photo.location === '体育馆' ? 'gym' : 'library']) {
      notify('对应地点的影像共享授权未开启')
      return
    }
    onImportMemory({
      src: photo.src,
      date: photo.date,
      title: photo.title,
      note: `这张影像来自${photo.device}，经本人确认后收进成长相册。它不仅是一次通行或签到，也是一段可以长期保存的校园经历。`,
      location: photo.location,
      mood: '充实',
      tag: photo.location === '体育馆' ? '运动健康' : '校园生活',
      source: '校园授权设备',
      device: photo.device,
    })
    setCandidates((items) => items.map((item) => item.id === photo.id ? { ...item, status: '已收藏' } : item))
    notify('照片已收进成长相册，并保留了来源信息')
  }

  function exportRequest() {
    const content = `留迹 · 校园授权影像接入需求单\n\n申请地点：${requestPlace}\n用途：将学生本人授权影像共享至个人成长档案\n必要接口：影像获取、时间地点元数据、本人匹配结果、删除与撤回接口\n数据边界：本人确认后归档；默认模糊无关人员；支持撤回授权和删除个人副本\n说明：人脸识别或签到设备不必然具备照片共享能力，需由学校确认实际设备与接口。\n生成时间：${new Date().toLocaleString('zh-CN')}`
    downloadText(`留迹-${requestPlace}影像接入需求单.txt`, content, 'text/plain;charset=utf-8')
    notify('接入需求单已导出，可交给老师或学校信息化部门')
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="AUTHORIZED CAMPUS IMAGING" title="让校园设备留下的，不只是通行记录。" description="在学校授权与设备能力范围内，把学生自己的照片共享给本人，经确认后沉淀为长期成长档案。"><DemoTag>设备与匹配为演示数据</DemoTag></FeatureIntro>

      <section className="x-source-flow" aria-label="授权影像归档流程">
        <article><span>01</span><ScanFace size={22} /><strong>授权设备采集</strong><p>仅接入学校允许且具备影像接口的终端</p></article>
        <ChevronRight size={18} />
        <article><span>02</span><ShieldCheck size={22} /><strong>本人匹配与授权</strong><p>按地点授权，不把识别结果直接公开</p></article>
        <ChevronRight size={18} />
        <article><span>03</span><Inbox size={22} /><strong>本人确认照片</strong><p>收藏或忽略，选择权交给学生</p></article>
        <ChevronRight size={18} />
        <article><span>04</span><ImagePlus size={22} /><strong>沉淀成长档案</strong><p>进入地图、相册、纪念册与共创</p></article>
      </section>

      <div className="x-source-layout">
        <section className="x-paper x-device-section">
          <div className="x-card-heading"><div><Camera size={20} /><h3>校园影像来源</h3></div><DemoTag>{devices.filter((item) => item.status === '演示接入').length} 个演示接入</DemoTag></div>
          <p className="x-source-intro">不同学校、不同楼栋的设备能力并不相同。这里展示可配置的接入模型，不代表学校已经开放接口。</p>
          <div className="x-device-list">{devices.map((device) => <article key={device.id}>
            <div className={`x-device-icon ${scopes[device.id] ? 'active' : ''}`}><Building2 size={19} /></div>
            <div className="x-device-copy"><div><strong>{device.name}</strong><span className={`x-device-status ${device.status === '演示接入' ? 'online' : ''}`}>{device.status}</span></div><p><MapPin size={12} />{device.place} · {device.capability}</p><small>{device.note}</small></div>
            <Toggle checked={scopes[device.id]} onChange={() => { setScopes((value) => ({ ...value, [device.id]: !value[device.id] })); notify(`${device.place}的授权偏好已在本机更新`) }} label={`${device.place}影像共享授权`} />
          </article>)}</div>
        </section>

        <aside className="x-paper x-consent-card">
          <div className="x-card-heading"><div><FileKey size={20} /><h3>我的共享授权</h3></div><DemoTag>本机保存</DemoTag></div>
          <div className="x-permission-row"><div><strong>接收本人校园影像</strong><span>关闭后，待确认照片不会进入相册</span></div><Toggle checked={consent} onChange={() => setConsent(!consent)} label="接收本人校园影像" /></div>
          <div className="x-permission-row"><div><strong>默认模糊无关人员</strong><span>分享与导出时优先保护同框者</span></div><Toggle checked={blur} onChange={() => setBlur(!blur)} label="默认模糊无关人员" /></div>
          <div className="x-rights-list"><p><Check size={14} />只接收匹配到本人的候选影像</p><p><Check size={14} />每张由本人确认后才进入相册</p><p><Check size={14} />保留设备、地点和时间来源</p><p><Check size={14} />支持撤回共享和删除个人副本</p></div>
          <div className="x-retention-note">个人副本保留：直到我手动删除<br />校方原始记录周期：以学校制度为准</div>
        </aside>
      </div>

      <section className="x-paper x-photo-inbox">
        <div className="x-card-heading"><div><Inbox size={20} /><h3>我的影像收件箱</h3></div><span className="x-count-badge">{counts.pending} 张待确认</span></div>
        <div className="x-filter-row">{['待确认', '已收藏', '已忽略'].map((item) => <button key={item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>{item}</button>)}</div>
        {!consent && <div className="x-empty-inbox"><ShieldCheck size={25} /><strong>校园影像共享已暂停</strong><p>重新开启“接收本人校园影像”后，可以继续处理候选照片。</p></div>}
        {consent && visible.length === 0 && <div className="x-empty-inbox"><Inbox size={25} /><strong>这一组已经整理完了</strong><p>切换到其他状态查看照片。</p></div>}
        {consent && visible.length > 0 && <div className="x-candidate-grid">{visible.map((photo) => <article key={photo.id}>
          <div className={`x-candidate-image ${!blur ? '' : 'privacy-blur'}`}><img src={photo.src} alt={photo.title} /><span>{photo.score}</span></div>
          <div className="x-candidate-copy"><strong>{photo.title}</strong><p>{photo.device}</p><small>{photo.date} {photo.time} · {photo.location}</small></div>
          {photo.status === '待确认' ? <div className="x-candidate-actions"><button className="primary-button" onClick={() => importPhoto(photo)}><Check size={15} />收进相册</button><button className="secondary-button" onClick={() => { setCandidates((items) => items.map((item) => item.id === photo.id ? { ...item, status: '已忽略' } : item)); notify('已从待确认列表忽略，不影响校方原始记录') }}><X size={15} />忽略</button></div> : <span className={`x-candidate-state ${photo.status === '已收藏' ? 'saved' : ''}`}>{photo.status === '已收藏' ? <Check size={15} /> : <X size={15} />}{photo.status}</span>}
        </article>)}</div>}
        <p className="x-setting-caption">当前照片与匹配分数均为演示数据；“忽略”只改变学生个人收件箱，不操作学校设备或原始记录。</p>
      </section>

      <section className="x-paper x-access-request">
        <div><Info size={21} /><span><strong>人脸识别设备不等于照片共享接口</strong><p>真正接入需要学校确认设备是否留存图像、是否提供接口，以及学生授权、撤回和删除如何落实。</p></span></div>
        <label>希望接入的地点<select value={requestPlace} onChange={(event) => setRequestPlace(event.target.value)}>{['校门', '图书馆', '教学楼 / 教室', '学生宿舍', '体育馆', '实验室'].map((place) => <option key={place}>{place}</option>)}</select></label>
        <button className="secondary-button" onClick={exportRequest}><Download size={16} />导出接入需求单</button>
      </section>
    </div>
  )
}
