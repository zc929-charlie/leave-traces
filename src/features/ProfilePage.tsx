import { useEffect, useState } from 'react'
import { BellRing, Bot, Check, Database, Download, EyeOff, FileClock, Link2, Loader2, LockKeyhole, LogIn, Save, ScanFace, Settings2, ShieldCheck, UserRound } from 'lucide-react'
import { DemoTag, FeatureIntro, Toggle, downloadText } from './shared'
import { checkAiStatus, type AiStatus } from '../lib/ai-client'
import { ApiClientError, client, getApiBase, setApiBase } from '../lib/api-client'
import { useAuth } from '../lib/auth-context'
import { getPermission, getReminderTime, notificationSupported, requestPermission, saveReminderTime, showLocalNotification, type NotifyPermission } from '../lib/local-notify'
import type { Memory, Notify } from './shared'
import './features.css'

type GoalSummary = { id: string; title: string; progress: number }

export default function ProfilePage({ memories, goals, onExport, notify, onSwitchAccount }: { memories: Memory[]; goals: GoalSummary[]; onExport: () => void; notify: Notify; onSwitchAccount: () => void }) {
  const [profile, setProfile] = useState(() => {
    try { return JSON.parse(localStorage.getItem('liuji-profile') || '') } catch { return { name: '林同学', major: '软件工程 · 2025 级', bio: '把普通的日常，慢慢写成成长。' } }
  })
  const [privacy, setPrivacy] = useState({ face: true, blur: true, emotion: false, together: true, reminder: true, weekly: true, blind: false })
  const [pushTime, setPushTime] = useState(() => getReminderTime())
  const [notifyPermission, setNotifyPermission] = useState<NotifyPermission>(() => getPermission())
  const [retention, setRetention] = useState('毕业前保留')
  const [confirmExit, setConfirmExit] = useState(false)

  const { status: authStatus, user } = useAuth()
  const isServerAccount = authStatus === 'authenticated'

  // 服务端账号：接口地址（默认同源 api 或本机演示后端）
  const [serverUrl, setServerUrl] = useState(() => getApiBase())
  const [serverStatus, setServerStatus] = useState('')
  const [testingServer, setTestingServer] = useState(false)

  // AI 模型设置：Base URL / 模型 / Key 只提交给本机演示服务，不下发回浏览器
  const [aiForm, setAiForm] = useState({ baseURL: '', model: '', imageModel: '', visionModel: '', apiKey: '' })
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null)
  const [testingAi, setTestingAi] = useState(false)

  useEffect(() => {
    checkAiStatus().then(setAiStatus)
  }, [isServerAccount])

  async function testServer() {
    setApiBase(serverUrl)
    setTestingServer(true)
    setServerStatus('')
    try {
      const res = await client.get<{ ok: boolean; accounts: number }>('/health')
      setServerStatus(`连接成功 · 服务端已有 ${res.accounts} 个账号`)
    } catch (e) {
      setServerStatus(e instanceof ApiClientError ? `连接失败：${e.message}` : '连接失败，请确认演示服务已启动')
    } finally {
      setTestingServer(false)
    }
  }

  async function saveAiConfig() {
    if (!isServerAccount) {
      notify('请先在登录页使用「服务端账号」登录，再配置模型')
      return
    }
    setTestingAi(true)
    setAiStatus(null)
    try {
      await client.put('/ai/config', aiForm)
      setAiStatus(await checkAiStatus())
      window.dispatchEvent(new Event('liuji-proxy-change'))
      setAiForm((form) => ({ ...form, apiKey: '' }))
      notify('模型设置已保存到本机演示服务')
    } catch (e) {
      notify(e instanceof ApiClientError ? e.message : '保存失败，请确认演示服务已启动')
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

  function exportData() {
    downloadText('留迹-本地数据备份.json', JSON.stringify({ profile, privacy, pushTime, retention, memories, goals }, null, 2), 'application/json;charset=utf-8')
    notify('本地数据备份已导出')
  }

  return (
    <div className="x-profile-page page-enter">
      <FeatureIntro eyebrow="ACCOUNT & PRIVACY" title="你的回忆，由你决定如何保存。" description="管理个人资料、影像授权、情绪分析、定时推送与本地数据。"><DemoTag>无需登录即可体验</DemoTag></FeatureIntro>

      <section className="x-paper x-account-card">
        <div className="x-card-heading">
          <div><UserRound size={20} /><h3>账号</h3></div>
          <DemoTag>{authStatus === 'authenticated' ? '服务端账号' : authStatus === 'local' ? '本机账号' : '访客试用'}</DemoTag>
        </div>
        <div className="x-account-row">
          <div className="x-account-avatar">{authStatus === 'guest' ? '迹' : (user?.displayName.slice(0, 1) || '我')}</div>
          <div>
            <strong>{authStatus === 'guest' ? '访客体验' : user?.displayName}</strong>
            <small>
              {authStatus === 'authenticated'
                ? `手机号 ${user?.phone ? user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : '—'} · 数据同步到本机演示服务`
                : authStatus === 'local'
                  ? `手机号 ${user?.phone ? user.phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : '—'} · 仅保存在当前浏览器`
                  : '未登录，数据只保存在当前浏览器'}
            </small>
          </div>
        </div>
        <div className="x-account-actions">
          {authStatus === 'guest' ? (
            <button className="primary-button" onClick={() => setConfirmExit(true)}><LogIn size={16} />登录 / 注册</button>
          ) : (
            <>
              <button className="primary-button danger" onClick={() => setConfirmExit(true)}>退出登录</button>
              <button className="secondary-button" onClick={() => setConfirmExit(true)}>切换账号</button>
            </>
          )}
        </div>
        <p className="x-setting-caption">
          {authStatus === 'guest'
            ? '登录后可在不同设备上恢复相册与目标；也可以继续用访客身份试用。'
            : '退出或切换账号后，当前账号的相册、目标与活动会保留，重新登录即可继续查看。'}
        </p>
      </section>
      <div className="x-profile-layout">
        <section className="x-paper x-profile-card">
          <div className="x-profile-avatar">{profile.name.slice(0, 1)}</div><h2>{profile.name}</h2><p>{profile.major}</p><span>{profile.bio}</span>
          <div className="x-profile-stats"><div><strong>{memories.length}</strong><span>成长记录</span></div><div><strong>{goals.length}</strong><span>目标计划</span></div><div><strong>4</strong><span>校园称号</span></div></div>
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
        <div className="x-card-heading"><div><Link2 size={20} /><h3>服务端账号</h3></div><DemoTag>{authStatus === 'authenticated' ? '已登录' : authStatus === 'local' ? '本机账号' : '未登录'}</DemoTag></div>
        <p className="x-ai-setup-intro">
          服务端账号由本机演示服务提供（注册、登录、按账号同步相册与目标）。双击打开或不同端口访问时，需要在这里填写服务地址；
          当前账号：{authStatus === 'authenticated' ? `${user?.displayName}（服务端）` : authStatus === 'local' ? `${user?.displayName}（仅本机）` : '访客 / 未登录'}。
        </p>
        <label className="x-retention-select">服务地址<input
          type="url"
          value={serverUrl}
          onChange={(event) => setServerUrl(event.target.value)}
          placeholder="http://127.0.0.1:8787/api"
        /></label>
        <div className="x-ai-setup-actions">
          <button className="secondary-button" onClick={testServer} disabled={testingServer || !serverUrl.trim()}>
            {testingServer ? <Loader2 size={16} className="spin" /> : <Link2 size={16} />}
            {testingServer ? '正在检测…' : '保存并测试连接'}
          </button>
        </div>
        {serverStatus && <div className={`x-ai-status ${serverStatus.startsWith('连接成功') ? 'ok' : 'warn'}`}><ShieldCheck size={16} /><span>{serverStatus}</span></div>}
        <p className="x-setting-caption">启动方式：在项目目录执行 <code>npm run demo</code>（或双击包内 <code>启动演示服务.bat</code>），然后到登录页使用「服务端账号」注册或登录。正式后端仍需团队恢复 db/schema，本服务只用于演示。</p>
      </section>

      <section className="x-paper x-ai-setup-card">
        <div className="x-card-heading"><div><Bot size={20} /><h3>AI 模型设置</h3></div><DemoTag>{(aiStatus?.configured||aiStatus?.guideModel) ? '已配置' : '未配置'}</DemoTag></div>
        <p className="x-ai-setup-intro">{aiStatus?.guideModel?'当前模型 '+aiStatus.guideModel:'未配置时使用本地检索。'} 使用模型时会发送提问、对话片段、已确认记忆及相关记录文字。服务端账号可单独配置接口，密钥保存在本机服务目录。</p>
        <label className="x-retention-select">接口地址<input value={aiForm.baseURL} onChange={(event) => setAiForm((form) => ({ ...form, baseURL: event.target.value }))} placeholder="https://api.deepseek.com/v1" /></label>
        <label className="x-retention-select">文本模型<input value={aiForm.model} onChange={(event) => setAiForm((form) => ({ ...form, model: event.target.value }))} placeholder="deepseek-flash" /></label>
        <label className="x-retention-select">图像模型（可选）<input value={aiForm.imageModel} onChange={(event) => setAiForm((form) => ({ ...form, imageModel: event.target.value }))} placeholder="例如 seedream-3.0" /></label>
        <label className="x-retention-select">视觉模型（可选，用于识别学校地图）<input value={aiForm.visionModel} onChange={(event) => setAiForm((form) => ({ ...form, visionModel: event.target.value }))} placeholder="留空则用上面的文本模型" /></label>
        <label className="x-retention-select">API Key<input type="password" value={aiForm.apiKey} onChange={(event) => setAiForm((form) => ({ ...form, apiKey: event.target.value }))} placeholder={aiStatus?.configured ? '已保存，留空则沿用原 Key' : 'sk-...'} /></label>
        <div className="x-ai-setup-actions">
          <button className="primary-button" onClick={saveAiConfig} disabled={testingAi || !aiForm.baseURL.trim() || !aiForm.model.trim()}>
            {testingAi ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            {testingAi ? '正在保存…' : '保存模型设置'}
          </button>
        </div>
        {aiStatus && (
          <div className={`x-ai-status ${(aiStatus.configured || aiStatus.guideModel) ? 'ok' : 'warn'}`}>
            {(aiStatus.configured || aiStatus.guideModel) ? <Check size={16} /> : <ShieldCheck size={16} />}
            <span>
              {(aiStatus.configured || aiStatus.guideModel)
                ? `已配置 · 文本模型 ${aiStatus.guideModel||aiStatus.textModel}${aiStatus.imageModel ? ` · 图像模型 ${aiStatus.imageModel}` : ''}`
                : `尚未配置：${aiStatus.reason ?? '请填写接口地址、模型与 Key'}`}
            </span>
          </div>
        )}
        <p className="x-setting-caption">保存后可回到「助手」验证：能正常回答即为真实模型调用；失败时会显示上游返回的具体原因。需要先登录服务端账号，Key 才归属到你的账号。</p>
      </section>

      <section className="x-paper x-data-card">
        <div className="x-card-heading"><div><Database size={20} /><h3>数据与档案管理</h3></div><DemoTag>本地数据</DemoTag></div>
        <div className="x-data-actions"><button onClick={onExport}><FileClock size={22} /><strong>导出成长档案</strong><span>照片、随记与目标 · HTML</span><Download size={17} /></button><button onClick={exportData}><Database size={22} /><strong>备份全部本地数据</strong><span>包含设置与记录 · JSON</span><Download size={17} /></button></div>
        <p>服务端账号的数据会同步到本机演示服务；访客与本机账号的数据只存在当前浏览器，清除浏览器数据会一并清除。</p>
      </section>

      {confirmExit && (
        <div className="x-feature-modal" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setConfirmExit(false)}>
          <section className="x-login-modal" role="dialog" aria-modal="true" aria-label="确认退出登录">
            <div className="x-profile-avatar">{authStatus === 'guest' ? '迹' : (user?.displayName.slice(0, 1) || '我')}</div>
            <h2>{authStatus === 'guest' ? '切换账号' : `退出 ${user?.displayName || '当前账号'}？`}</h2>
            <p>{authStatus === 'guest' ? '将回到登录页，可选择服务端账号、本机账号或继续访客试用。' : '退出后需要重新登录才能看到这个账号的相册与目标；数据仍保留，不会被删除。'}</p>
            <div className="x-account-modal-actions">
              <button className="primary-button" onClick={() => { setConfirmExit(false); onSwitchAccount() }}>{authStatus === 'guest' ? '去登录 / 注册' : '确认退出'}</button>
              <button className="secondary-button" onClick={() => setConfirmExit(false)}>取消</button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
