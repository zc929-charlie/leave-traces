import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BellRing, Bot, Check, Database, Download, EyeOff, FileClock, Link2, Loader2, LockKeyhole, LogIn, Save, ScanFace, Settings2, ShieldCheck, UserRound, X } from 'lucide-react'
import { DemoTag, FeatureIntro, Toggle, downloadText } from './shared'
import { checkAiStatus, getProxyUrl, setProxyUrl, type AiStatus } from '../lib/ai-client'
import { getPermission, getReminderTime, notificationSupported, requestPermission, saveReminderTime, showLocalNotification, type NotifyPermission } from '../lib/local-notify'
import type { Memory, Notify } from './shared'
import './features.css'

type GoalSummary = { id: string; title: string; progress: number }

export default function ProfilePage({ memories, goals, onExport, notify }: { memories: Memory[]; goals: GoalSummary[]; onExport: () => void; notify: Notify }) {
  const [profile, setProfile] = useState(() => {
    try { return JSON.parse(localStorage.getItem('liuji-profile') || '') } catch { return { name: '林同学', major: '软件工程 · 2025 级', bio: '把普通的日常，慢慢写成成长。' } }
  })
  const [privacy, setPrivacy] = useState({ face: true, blur: true, emotion: false, together: true, reminder: true, weekly: true, blind: false })
  const [pushTime, setPushTime] = useState(() => getReminderTime())
  const [notifyPermission, setNotifyPermission] = useState<NotifyPermission>(() => getPermission())
  const [retention, setRetention] = useState('毕业前保留')
  const [loginOpen, setLoginOpen] = useState(false)
  const [phone, setPhone] = useState('')

  // AI 服务设置（静态页面 → Cloudflare Worker 代理）
  const [proxyUrl, setProxyUrlInput] = useState(() => getProxyUrl())
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [testingAi, setTestingAi] = useState(false)

  useEffect(() => {
    if (getProxyUrl()) checkAiStatus().then(setAiStatus)
  }, [])

  async function testAiConnection() {
    setProxyUrl(proxyUrl)
    setTestingAi(true)
    setAiStatus(null)
    try {
      setAiStatus(await checkAiStatus())
    } finally {
      setTestingAi(false)
    }
  }

  function saveProfile() {
    localStorage.setItem('liuji-profile', JSON.stringify(profile))
    notify('个人资料已保存在当前浏览器')
  }

  async function enableNotifications() {
    if (!notificationSupported()) {
      notify('当前浏览器不支持通知，或未使用 HTTPS 访问')
      return
    }
    const result = await requestPermission()
    setNotifyPermission(result)
    if (result === 'granted') {
      await showLocalNotification('留迹 · 通知已开启', '以后到提醒时间，我会在这里喊你回看旧时光。', 'liuji-permission-test')
      notify('本地通知已开启')
    } else if (result === 'denied') {
      notify('通知权限被拒绝，可在浏览器地址栏的锁形图标里重新允许')
    } else {
      notify('未获得通知权限')
    }
  }

  function savePushSettings() {
    saveReminderTime(pushTime)
    notify(`提醒时间已设为每日 ${pushTime}（页面打开时生效）`)
  }

  async function sendTestNotification() {
    const ok = await showLocalNotification('留迹 · 那年今日', '这是一条测试提醒，说明本地通知已经打通。', 'liuji-test')
    notify(ok ? '测试通知已发送，请查看通知栏' : '请先开启通知权限再测试')
  }

  function demoLogin(event: FormEvent) {
    event.preventDefault()
    if (!phone.trim()) return
    setLoginOpen(false)
    notify('演示账号登录成功，未连接真实账号系统')
  }

  function exportData() {
    downloadText('留迹-本地数据备份.json', JSON.stringify({ profile, privacy, pushTime, retention, memories, goals }, null, 2), 'application/json;charset=utf-8')
    notify('本地数据备份已导出')
  }

  return (
    <div className="x-profile-page page-enter">
      <FeatureIntro eyebrow="ACCOUNT & PRIVACY" title="你的回忆，由你决定如何保存。" description="管理个人资料、影像授权、情绪分析、定时推送与本地数据。"><DemoTag>无需登录即可体验</DemoTag></FeatureIntro>
      <div className="x-profile-layout">
        <section className="x-paper x-profile-card">
          <div className="x-profile-avatar">{profile.name.slice(0, 1)}</div><h2>{profile.name}</h2><p>{profile.major}</p><span>{profile.bio}</span>
          <div className="x-profile-stats"><div><strong>{memories.length}</strong><span>成长记录</span></div><div><strong>{goals.length}</strong><span>目标计划</span></div><div><strong>4</strong><span>校园称号</span></div></div>
          <button className="secondary-button" onClick={() => setLoginOpen(true)}><LogIn size={16} />登录 / 切换演示账号</button>
        </section>

        <section className="x-paper x-profile-form">
          <div className="x-card-heading"><div><UserRound size={20} /><h3>个人资料</h3></div></div>
          <label>昵称<input value={profile.name} onChange={(event) => setProfile((value: typeof profile) => ({ ...value, name: event.target.value }))} /></label>
          <label>年级与专业<input value={profile.major} onChange={(event) => setProfile((value: typeof profile) => ({ ...value, major: event.target.value }))} /></label>
          <label>成长签名<textarea rows={3} value={profile.bio} onChange={(event) => setProfile((value: typeof profile) => ({ ...value, bio: event.target.value }))} /></label>
          <button className="primary-button" onClick={saveProfile}><Save size={16} />保存资料</button>
        </section>
      </div>

      <div className="x-two-columns">
        <section className="x-paper x-settings-card">
          <div className="x-card-heading"><div><ShieldCheck size={20} /><h3>影像与隐私设置</h3></div><LockKeyhole size={17} /></div>
          <div className="x-permission-row"><div><strong><ScanFace size={16} />授权人脸影像归档</strong><span>仅处理授权终端中的本人影像</span></div><Toggle checked={privacy.face} onChange={() => setPrivacy((value) => ({ ...value, face: !value.face }))} label="人脸影像归档" /></div>
          <div className="x-permission-row"><div><strong><EyeOff size={16} />自动模糊无关人员</strong><span>导出公开分享卡时默认开启</span></div><Toggle checked={privacy.blur} onChange={() => setPrivacy((value) => ({ ...value, blur: !value.blur }))} label="模糊无关人员" /></div>
          <div className="x-permission-row"><div><strong><ScanFace size={16} />允许表情线索分析</strong><span>关闭后不生成情绪标签与关怀建议</span></div><Toggle checked={privacy.emotion} onChange={() => setPrivacy((value) => ({ ...value, emotion: !value.emotion }))} label="表情线索分析" /></div>
          <div className="x-permission-row"><div><strong><UserRound size={16} />允许发起同框授权</strong><span>对方同意前仅显示模糊头像和次数</span></div><Toggle checked={privacy.together} onChange={() => setPrivacy((value) => ({ ...value, together: !value.together }))} label="同框授权" /></div>
          <label className="x-retention-select">影像保留期限<select value={retention} onChange={(event) => setRetention(event.target.value)}><option>仅保留 30 天</option><option>仅保留本学期</option><option>毕业前保留</option><option>直到我手动删除</option></select></label>
        </section>

        <section className="x-paper x-settings-card">
          <div className="x-card-heading"><div><BellRing size={20} /><h3>定时推送</h3></div><Settings2 size={17} /></div>
          <div className="x-permission-row"><div><strong>那年今日</strong><span>次年同日推送历史影像</span></div><Toggle checked={privacy.reminder} onChange={() => setPrivacy((value) => ({ ...value, reminder: !value.reminder }))} label="那年今日推送" /></div>
          <div className="x-permission-row"><div><strong>每周成长回顾</strong><span>整理目标、照片与随记</span></div><Toggle checked={privacy.weekly} onChange={() => setPrivacy((value) => ({ ...value, weekly: !value.weekly }))} label="每周成长回顾" /></div>
          <div className="x-permission-row"><div><strong>时光盲盒</strong><span>随机推送旧照片与提示</span></div><Toggle checked={privacy.blind} onChange={() => setPrivacy((value) => ({ ...value, blind: !value.blind }))} label="时光盲盒推送" /></div>
          <label className="x-retention-select">每日提醒时间<input type="time" value={pushTime} onChange={(event) => setPushTime(event.target.value)} /></label>
          <div className="x-ai-setup-actions">
            {notifyPermission !== 'granted' && <button className="secondary-button" onClick={enableNotifications} disabled={!notificationSupported()}><BellRing size={16} />开启本地通知</button>}
            <button className="secondary-button" onClick={savePushSettings}><Check size={16} />保存提醒时间</button>
            {notifyPermission === 'granted' && <button className="secondary-button" onClick={sendTestNotification}><BellRing size={16} />发送测试通知</button>}
          </div>
          <p className="x-setting-caption">
            当前为<strong>本地通知</strong>（免费、无需服务器）：开启后，页面打开且到达提醒时间时会弹出浏览器通知；关闭页面后无法推送。
            跨设备的后台 Web Push 需要服务端保存密钥与订阅并常驻调度，纯静态免费方案暂不支持，未做伪装。权限状态：{notifyPermission === 'granted' ? '已开启' : notifyPermission === 'denied' ? '已拒绝' : notifyPermission === 'unsupported' ? '浏览器不支持' : '未开启'}。
          </p>
        </section>
      </div>

      <section className="x-paper x-ai-setup-card">
        <div className="x-card-heading"><div><Bot size={20} /><h3>AI 服务设置</h3></div><DemoTag>免费方案</DemoTag></div>
        <p className="x-ai-setup-intro">接入免费大模型后，「智能回顾」会基于你自己的记录真实作答，「如果当时」会生成真正的 AI 重绘图。API 密钥只保存在服务端，本页面不接触密钥。</p>
        <label className="x-retention-select">代理服务地址（Cloudflare Worker）<input
          type="url"
          value={proxyUrl}
          onChange={(event) => setProxyUrlInput(event.target.value)}
          placeholder="https://liuji-ai.你的子域.workers.dev"
        /></label>
        <div className="x-ai-setup-actions">
          <button className="primary-button" onClick={testAiConnection} disabled={testingAi || !proxyUrl.trim()}>
            {testingAi ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />}
            {testingAi ? '正在连接…' : '保存并测试连接'}
          </button>
          {proxyUrl && <button className="secondary-button" onClick={() => { setProxyUrlInput(''); setProxyUrl(''); setAiStatus(null); notify('已清除 AI 服务地址') }}>清除</button>}
        </div>
        {aiStatus && (
          <div className={`x-ai-status ${aiStatus.configured ? 'ok' : 'warn'}`}>
            {aiStatus.configured ? <Check size={16} /> : <ShieldCheck size={16} />}
            <span>
              {aiStatus.configured
                ? `连接成功 · 文本模型 ${aiStatus.textModel} · 图像模型 ${aiStatus.imageModel}`
                : `已连接到代理，但服务端尚未配置密钥：${aiStatus.reason ?? '请检查 Worker 的 BIGMODEL_API_KEY'}`}
            </span>
          </div>
        )}
        <p className="x-setting-caption">还没有代理地址？按 README 的「免费接入指南」用 Cloudflare Workers 免费层 + 智谱免费模型搭建，约 5 分钟，全程无需付费。未配置时智能体明确显示「未接入」，不会用规则回复冒充。</p>
      </section>

      <section className="x-paper x-data-card">
        <div className="x-card-heading"><div><Database size={20} /><h3>数据与档案管理</h3></div><DemoTag>本地数据</DemoTag></div>
        <div className="x-data-actions"><button onClick={onExport}><FileClock size={22} /><strong>导出成长档案</strong><span>照片、随记与目标 · HTML</span><Download size={17} /></button><button onClick={exportData}><Database size={22} /><strong>备份全部本地数据</strong><span>包含设置与记录 · JSON</span><Download size={17} /></button></div>
        <p>当前版本没有服务器账号体系，清除浏览器数据会同时清除新增记录与设置。</p>
      </section>

      {loginOpen && <div className="x-feature-modal"><section className="x-login-modal"><button className="icon-button" onClick={() => setLoginOpen(false)}><X size={18} /></button><div className="x-profile-avatar">迹</div><h2>登录留迹演示账号</h2><p>仅演示登录界面，不发送验证码，也不会上传手机号。</p><form onSubmit={demoLogin}><input required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="输入任意 11 位数字作为演示账号" inputMode="numeric" /><input placeholder="任意验证码，例如 123456" inputMode="numeric" /><button className="primary-button" type="submit" disabled={!phone.trim()}><LogIn size={16} />进入演示账号</button></form></section></div>}
    </div>
  )
}
