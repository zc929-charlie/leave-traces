import { demoImage } from '@/lib/demo-tools'
import { useEffect, useRef, useState } from 'react'
import { AudioLines, BellOff, Check, Dice5, Gift, HeartHandshake, Image as ImageIcon, KeyRound, Loader2, LockKeyhole, Mail, Mic, PartyPopper, Send, ShieldCheck, Sparkles, Square, Ticket, WandSparkles } from 'lucide-react'
import { DemoTag, FeatureIntro, Toggle, downloadText } from './shared'
import { AiClientError, checkAiStatus, generateImage, isAiConfigured } from '../lib/ai-client'
import type { Memory, Notify } from './shared'

type FutureLetter = { id: number; date: string; text: string; created: string }
type Wish = { id: number; text: string; done: boolean; ticket: string }

export default function MemoryLab({ memories, notify }: { memories: Memory[]; notify: Notify }) {
  const [auth, setAuth] = useState<'locked' | 'pending' | 'open'>('locked')
  const [blindOpen, setBlindOpen] = useState(false)
  const [blindPush, setBlindPush] = useState(true)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(10)
  const [audioUrl, setAudioUrl] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const timerRef = useRef<number | null>(null)
  const countdownRef = useRef<number | null>(null)
  const [letterDate, setLetterDate] = useState('2027-06-01')
  const [letterText, setLetterText] = useState('')
  const [letters, setLetters] = useState<FutureLetter[]>([{ id: 1, date: '2027-06-01', created: '2026-12-10', text: '希望那时的你，仍然愿意认真记录普通的一天。' }])
  const [scenario, setScenario] = useState('如果当时再多坚持一天')
  // 真实 AI 虚构重绘（智谱 CogView-3-Flash 免费）
  const [aiReady, setAiReady] = useState(false)
  const [redrawing, setRedrawing] = useState(false)
  const [redrawUrl, setRedrawUrl] = useState('')
  const [redrawModel, setRedrawModel] = useState('')
  const [redrawError, setRedrawError] = useState('')

  useEffect(() => {
    if (!isAiConfigured()) return
    let alive = true
    checkAiStatus().then((s) => { if (alive) setAiReady(s.configured) })
    return () => { alive = false }
  }, [])

  async function generateRedraw() {
    if (redrawing) return
    setRedrawing(true)
    setRedrawError('')
    setRedrawUrl('')
    const base = memories[0]
    const sceneMap: Record<string, string> = {
      '如果当时再多坚持一天': '画面里是一个年轻人在夜晚的书桌前多坚持了一会儿，暖色台灯，认真而平静',
      '如果当时选择了另一条路': '画面里是一个年轻人站在岔路口，两条不同的道路延伸向远方，清晨的光',
      '如果当时把想法说出来': '画面里是几个年轻人围坐在一起坦诚交流，气氛温暖真诚，室内暖光',
    }
    const scene = sceneMap[scenario] ?? scenario
    const prompt = `温暖治愈的插画风格，校园成长主题。${scene}。` +
      (base ? `灵感来自一段真实回忆：「${base.title}」，发生在${base.location || '校园'}。` : '') +
      '画面要有光影层次，柔和色调，不含任何文字。'
    try {
      const result = await generateImage(prompt, '1024x1024')
      setRedrawUrl(result.url)
      setRedrawModel(result.model)
      notify(`AI 重绘完成 · ${result.expiresHint}`)
    } catch (e) {
      const err = e as AiClientError
      setRedrawError(err.code === 'AI_NOT_CONFIGURED'
        ? '尚未接入 AI 服务。请到「我的 → AI 服务设置」填写代理地址后使用真实图像生成。'
        : `图像生成失败（${err.code}）：${err.message}`)
    } finally {
      setRedrawing(false)
    }
  }
  const [wishText, setWishText] = useState('')
  const [wishes, setWishes] = useState<Wish[]>([{ id: 1, text: '和队友完成第一次项目展示', done: false, ticket: '' }])
  const [celebrating, setCelebrating] = useState<number | null>(null)

  const playbackDate = new Date()
  playbackDate.setMonth(playbackDate.getMonth() + 6)

  function requestAuthorization() {
    setAuth('pending')
    window.setTimeout(() => { setAuth('open'); notify('演示授权已通过，同框回忆已解锁') }, 900)
  }

  function stopVoice() {
    if (timerRef.current) window.clearTimeout(timerRef.current)
    if (countdownRef.current) window.clearInterval(countdownRef.current)
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    setRecording(false)
  }

  async function startVoice() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => chunks.push(event.data)
      recorder.onstop = () => {
        setAudioUrl(URL.createObjectURL(new Blob(chunks, { type: recorder.mimeType })))
        stream.getTracks().forEach((track) => track.stop())
        notify('10 秒语音日记已保存，可立即回放')
      }
      recorderRef.current = recorder
      recorder.start()
      setRecording(true)
      setSeconds(10)
      countdownRef.current = window.setInterval(() => setSeconds((value) => Math.max(0, value - 1)), 1000)
      timerRef.current = window.setTimeout(stopVoice, 10000)
    } catch {
      notify('未获得麦克风权限，语音录制未开始')
    }
  }

  function saveLetter() {
    if (!letterText.trim() || !letterDate) return
    setLetters((items) => [...items, { id: Date.now(), date: letterDate, text: letterText.trim(), created: new Date().toISOString().slice(0, 10) }])
    setLetterText('')
    notify(`未来信已锁定至 ${letterDate}`)
  }

  function addWish() {
    if (!wishText.trim()) return
    setWishes((items) => [...items, { id: Date.now(), text: wishText.trim(), done: false, ticket: '' }])
    setWishText('')
  }

  function achieveWish(id: number) {
    const ticket = `LIUJI-${String(id).slice(-6)}`
    setWishes((items) => items.map((wish) => wish.id === id ? { ...wish, done: true, ticket } : wish))
    setCelebrating(id)
    window.setTimeout(() => setCelebrating(null), 2200)
  }

  return (
    <div className="x-stack">
      <FeatureIntro eyebrow="MEMORY LAB" title="给回忆，加一点想象与仪式感。" description="同框、盲盒、声音、未来信与虚构重绘，让成长档案不只是静态照片。"><DemoTag>部分为模拟交互</DemoTag></FeatureIntro>

      <div className="x-two-columns">
        <section className="x-paper x-together-card">
          <div className="x-card-heading"><div><HeartHandshake size={20} /><h3>同框回忆</h3></div><DemoTag>授权后可见</DemoTag></div>
          <div className={`x-together-preview ${auth !== 'open' ? 'locked' : ''}`}><img src={demoImage('/images/friends.jpg')} alt="同框好友" /><div className="x-blurred-avatars"><span>陈</span><span>周</span><span>许</span></div></div>
          {auth === 'locked' && <div className="x-lock-message"><LockKeyhole size={21} /><strong>发现 6 次同框</strong><p>当前只显示模糊头像和次数，对方授权后才解锁合影集与共同时间轴。</p><button className="primary-button" onClick={requestAuthorization}><KeyRound size={16} />请求授权</button></div>}
          {auth === 'pending' && <div className="x-lock-message"><ShieldCheck size={22} /><strong>授权请求已发送</strong><p>正在等待对方确认…</p></div>}
          {auth === 'open' && <div className="x-common-timeline"><p><Check size={15} />已解锁 4 张合影与 3 个共同节点</p><span>2026.09 初次相识</span><span>2026.11 一起完成课程展示</span><span>2026.12 加入同一个项目小组</span></div>}
        </section>

        <section className={`x-paper x-blind-card ${blindOpen ? 'opened' : ''}`}>
          <div className="x-card-heading"><div><Dice5 size={20} /><h3>时光盲盒</h3></div><Toggle checked={blindPush} onChange={() => setBlindPush(!blindPush)} label="盲盒推送" /></div>
          <button className="x-blind-visual" onClick={() => setBlindOpen(true)}><div className="x-light-dots" /><img src={memories[1]?.src} alt="时光盲盒剪影" /><span>{blindOpen ? '一段回忆被重新点亮' : '点击拆开今日盲盒'}</span></button>
          {!blindOpen ? <p className="x-hint">提示：一个有说有笑的下午 · 距离今天不久 · 与“学习”有关</p> : <div className="x-revealed-memory"><strong>{memories[1]?.title}</strong><p>{memories[1]?.note}</p></div>}
          <p className="x-setting-caption">{blindPush ? '每周一随机推送一段旧时光' : <><BellOff size={13} />盲盒推送已关闭</>}</p>
        </section>
      </div>

      <div className="x-three-columns">
        <section className="x-paper x-voice-card">
          <div className="x-card-heading"><div><AudioLines size={20} /><h3>语音日记</h3></div><DemoTag>10 秒录音</DemoTag></div>
          <div className={`x-voice-orb ${recording ? 'recording' : ''}`}><Mic size={28} /><span>{recording ? `${seconds}s` : '10s'}</span></div>
          <p>录下此刻的声音，并设置半年后回放提醒：{playbackDate.toLocaleDateString('zh-CN')}。</p>
          {audioUrl && <audio controls src={audioUrl} className="x-audio-player" />}
          <button className={recording ? 'secondary-button' : 'primary-button'} onClick={recording ? stopVoice : startVoice}>{recording ? <Square size={15} /> : <Mic size={16} />}{recording ? '提前结束' : audioUrl ? '重新录制' : '开始录音'}</button>
        </section>

        <section className="x-paper x-letter-card">
          <div className="x-card-heading"><div><Mail size={20} /><h3>未来信</h3></div><LockKeyhole size={17} /></div>
          <textarea value={letterText} onChange={(event) => setLetterText(event.target.value)} placeholder="写给未来某个日期的自己…" rows={4} />
          <input type="date" value={letterDate} onChange={(event) => setLetterDate(event.target.value)} />
          <button className="primary-button" disabled={!letterText.trim()} onClick={saveLetter}><Send size={15} />锁定这封信</button>
          <div className="x-letter-list">{letters.map((letter) => <article key={letter.id}><LockKeyhole size={14} /><div><strong>将于 {letter.date} 解锁</strong><span>{new Date() >= new Date(letter.date) ? letter.text : '内容已封存，到期后才能查看。'}</span></div></article>)}</div>
        </section>

        <section className="x-paper x-redraw-card">
          <div className="x-card-heading"><div><WandSparkles size={20} /><h3>如果当时</h3></div><DemoTag>{aiReady ? 'AI 真实生成' : '需接入 AI'}</DemoTag></div>
          <div className="x-redraw-image">
            {redrawUrl ? <img src={redrawUrl} alt="AI 虚构重绘场景" /> : <img src={memories[0]?.src} alt="原始回忆场景" />}
            {redrawUrl && <span>AI 虚构重绘 · {redrawModel}</span>}
          </div>
          <select value={scenario} onChange={(event) => { setScenario(event.target.value); setRedrawUrl(''); setRedrawError('') }}>
            <option>如果当时再多坚持一天</option><option>如果当时选择了另一条路</option><option>如果当时把想法说出来</option>
          </select>
          {redrawUrl && <p className="x-redraw-note">AI 根据这段回忆重新想象的画面，并非真实发生的场景。图片链接约 30 天后失效，可长按保存。</p>}
          {redrawError && <p className="x-redraw-error">{redrawError}</p>}
          <button className="secondary-button" onClick={generateRedraw} disabled={redrawing || !aiReady}>
            {redrawing ? <Loader2 size={16} className="spin" /> : <ImageIcon size={16} />}
            {redrawing ? '正在想象另一种可能…' : aiReady ? '生成另一种可能' : '需先接入 AI 服务'}
          </button>
          {!aiReady && <p className="x-setting-caption">未接入 AI 时不生成仅靠 CSS 变化的假图片。接入方式见「我的 → AI 服务设置」。</p>}
        </section>
      </div>

      <section className="x-paper x-wish-card">
        <div className="x-card-heading"><div><Gift size={20} /><h3>留影许愿池</h3></div><DemoTag>达成出票根</DemoTag></div>
        <div className="x-wish-form"><input value={wishText} onChange={(event) => setWishText(event.target.value)} placeholder="写下一个想与校园回忆一起完成的愿望…" /><button className="primary-button" onClick={addWish}><Sparkles size={16} />许下愿望</button></div>
        <div className="x-wish-list">{wishes.map((wish) => <article key={wish.id} className={wish.done ? 'done' : ''}>
          {celebrating === wish.id && <div className="x-confetti">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ left: `${index * 5.5}%`, animationDelay: `${(index % 5) * 0.08}s` }} />)}</div>}
          <PartyPopper size={20} /><div><strong>{wish.text}</strong><span>{wish.done ? `愿望已达成 · 票根 ${wish.ticket}` : '等待一个值得纪念的完成时刻'}</span></div>
          {wish.done ? <button className="secondary-button" onClick={() => { downloadText(`留迹-${wish.ticket}.txt`, `留迹愿望票根\n${wish.text}\n${wish.ticket}\n达成日期：${new Date().toLocaleDateString('zh-CN')}`, 'text/plain;charset=utf-8'); notify('愿望票根已导出') }}><Ticket size={16} />导出票根</button> : <button className="secondary-button" onClick={() => achieveWish(wish.id)}><Check size={16} />标记达成</button>}
        </article>)}</div>
      </section>
    </div>
  )
}
