import { useState } from 'react'
import { Activity, Award, BarChart3, Crown, Footprints, Heart, HelpCircle, MapPin, Moon, ScanFace, Share2, Sparkles, Stamp, Sun, TrendingUp, X } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { DemoTag, FeatureIntro, downloadIdentity, sharePage } from './shared'
import CampusMap from './CampusMap'
import PeopleStories from './PeopleStories'
import type { Memory, Notify } from './shared'

const emotionWeek = [
  { day: '周一', score: 58, sleep: 6.5 }, { day: '周二', score: 68, sleep: 7 }, { day: '周三', score: 64, sleep: 6 },
  { day: '周四', score: 76, sleep: 7.5 }, { day: '周五', score: 72, sleep: 7 }, { day: '周六', score: 84, sleep: 8 }, { day: '周日', score: 81, sleep: 8.2 },
]

const identities = [
  { title: '三楼常驻民', level: 1, evidence: '本月在图书馆三楼留下 12 次记录', color: '#b96950' },
  { title: '晨风收藏家', level: 3, evidence: '清晨七点至九点留下 8 次校园影像', color: '#6c8794' },
  { title: '实验楼夜行人', level: 2, evidence: '晚间实验楼记录占比达到 28%', color: '#68745c' },
  { title: '同框联络员', level: 3, evidence: '与 5 位同学产生同框回忆', color: '#9b7c51' },
]

export default function CampusLife({ memories, onAddMemory, notify }: { memories: Memory[]; onAddMemory: (location?: string) => void; notify: Notify }) {
  const [level, setLevel] = useState(1)
  const [stampShow, setStampShow] = useState(false)
  const [whyShow, setWhyShow] = useState(false)
  const [selectedId, setSelectedId] = useState(memories[0]?.id || 0)
  const [analysis, setAnalysis] = useState(false)

  function upgradeIdentity() {
    setLevel(4)
    setStampShow(true)
    notify('「三楼常驻民」已升级到 Lv.4')
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="CAMPUS FOOTPRINT" title="每一张照片都有地点，每一个地点都有故事。" description="沿着校园地图重新走过大学时光；地点由真实相册记录点亮，称号与统计仍保留演示口径。"><DemoTag>地图与相册已联动</DemoTag></FeatureIntro>

      <CampusMap memories={memories} onAddMemory={onAddMemory} notify={notify} />

      <section className="x-paper x-constellation-card">
        <div className="x-card-heading"><div><Sparkles size={20} /><h3>我的校园星座图</h3></div><DemoTag>42 个示例足迹</DemoTag></div>
        <svg className="x-constellation" viewBox="0 0 500 280" role="img" aria-label="校园足迹星座图">
          <path d="M55 192 L128 83 L225 141 L307 58 L421 111 L381 221 L225 141 L187 239 L55 192" fill="none" stroke="#90a291" strokeWidth="1.5" strokeDasharray="5 5" />
          {[[55,192],[128,83],[225,141],[307,58],[421,111],[381,221],[187,239]].map(([x,y], index) => <g key={index}><circle cx={x} cy={y} r={index === 2 ? 12 : 7} fill={index === 2 ? '#d27c57' : '#f5f1e6'} stroke="#627d69" strokeWidth="2" /><text x={x + 13} y={y - 12} fill="#738176" fontSize="12">{['体育馆','图书馆','创新中心','实验楼','湖边','食堂','宿舍'][index]}</text></g>)}
        </svg>
        <div className="x-compare-bars"><div><span>你的记录覆盖度</span><strong>68%</strong><i><b style={{ width: '68%' }} /></i></div><div><span>全校演示中位数</span><strong>41%</strong><i><b style={{ width: '41%' }} /></i></div></div>
        <p className="x-setting-caption">样本：本校演示档案 n=126 · 仅比较记录覆盖度，不评价个人生活。</p>
      </section>

      <PeopleStories notify={notify} />

      <section className="x-paper x-emotion-card">
        <div className="x-card-heading"><div><Activity size={20} /><h3>情绪曲线与关怀</h3></div><DemoTag>表情线索演示</DemoTag></div>
        <div className="x-emotion-layout">
          <div className="x-emotion-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={emotionWeek} margin={{ top: 15, right: 10, left: -20, bottom: 0 }}><CartesianGrid stroke="#e8ebe3" vertical={false} /><XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#879087' }} /><YAxis domain={[40, 100]} axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#a0a69f' }} /><Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e3e6dd', fontSize: 12 }} /><Line type="monotone" dataKey="score" name="记录状态指数" stroke="#6e9078" strokeWidth={3} dot={{ r: 4, fill: '#f9faf6', strokeWidth: 2 }} /></LineChart></ResponsiveContainer></div>
          <div className="x-emotion-insights"><article><Sun size={17} /><div><strong>场景关联</strong><p>图书馆记录后的“充实”标签占 71%（n=7）。</p></div></article><article><Moon size={17} /><div><strong>作息关联</strong><p>睡眠 ≥ 7.5 小时的日期，自记状态平均高 12 点（n=3）。</p></div></article><article><Heart size={17} /><div><strong>样本提示</strong><p>本周共 7 条有效记录，结论仅用于自我回顾。</p></div></article></div>
        </div>
        <div className="x-photo-emotion"><label>选择一张影像<select value={selectedId} onChange={(event) => { setSelectedId(Number(event.target.value)); setAnalysis(false) }}>{memories.map((memory) => <option key={memory.id} value={memory.id}>{memory.title}</option>)}</select></label><button className="primary-button" onClick={() => setAnalysis(true)}><ScanFace size={17} />分析表情线索</button>{analysis && <div className="x-care-response"><span>轻松 · 投入<DemoTag>模拟结果</DemoTag></span><p>看起来这一刻你很专注。值得庆祝的是，你不只完成了任务，也给这段努力留下了证据。要不要把今天的成就感写进随记？</p></div>}</div>
      </section>

      <section className="x-paper x-identity-section">
        <div className="x-card-heading"><div><Stamp size={20} /><h3>我的校园身份</h3></div><button className="text-button" onClick={() => setWhyShow(true)}><HelpCircle size={15} />为什么是这些称号</button></div>
        <div className="x-identity-grid">{identities.map((identity) => <article key={identity.title}><div className="x-hand-seal" style={{ color: identity.color, borderColor: identity.color }}><Award size={25} /><span>{identity.title.slice(0, 2)}</span></div><h3>{identity.title}</h3><strong>Lv.{identity.title === '三楼常驻民' ? level : identity.level}</strong><p>{identity.evidence}</p>{identity.title === '三楼常驻民' && <button className="secondary-button" onClick={upgradeIdentity}><Stamp size={16} />{level === 4 ? '再次盖章' : '现场升级到 Lv.4'}</button>}</article>)}</div>
        <div className="x-mayor-row"><Crown size={23} /><div><strong>本周市长 · 图书馆三楼</strong><span>以本周有效到访记录计，你暂时领先；下周一至 04:00 重新统计。</span></div><button className="primary-button" onClick={() => sharePage(`三楼常驻民 Lv.${level}`, notify)}><Share2 size={16} />分享身份</button><button className="secondary-button" onClick={async () => { await downloadIdentity('三楼常驻民', level, identities[0].evidence); notify('校园身份分享卡已导出') }}>导出身份卡</button></div>
        <div className="x-event-metrics"><div><Footprints size={18} /><strong>42</strong><span>足迹事件</span></div><div><MapPin size={18} /><strong>7</strong><span>到访地点</span></div><div><TrendingUp size={18} /><strong>12</strong><span>三楼记录</span></div><div><BarChart3 size={18} /><strong>4</strong><span>身份口径</span></div></div>
      </section>

      {stampShow && <div className="x-feature-modal"><section><button className="icon-button" onClick={() => setStampShow(false)}><X size={18} /></button><div className="x-stamp-animation"><Stamp size={52} /><span>Lv.4</span></div><h2>三楼常驻民</h2><p>新印章已落下。你在本月图书馆三楼的记录达到升级条件。</p><button className="primary-button" onClick={() => setStampShow(false)}>收下称号</button></section></div>}
      {whyShow && <div className="x-feature-modal"><section className="x-why-modal"><button className="icon-button" onClick={() => setWhyShow(false)}><X size={18} /></button><h2>称号的计算口径</h2><dl><dt>计数口径</dt><dd>同一地点间隔 30 分钟以上的有效记录计为一次到访。</dd><dt>时间区间</dt><dd>2026 秋季学期，身份升级使用最近 30 天记录。</dd><dt>数据来源</dt><dd>本人授权的影像场景与手动补记，不使用未授权同框数据。</dd><dt>降级规则</dt><dd>连续 30 天未达到当前等级阈值时降一级，历史最高称号仍保留。</dd></dl><button className="primary-button" onClick={() => setWhyShow(false)}>我知道了</button></section></div>}
    </div>
  )
}
