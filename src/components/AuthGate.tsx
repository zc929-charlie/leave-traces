import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Loader2, X } from 'lucide-react'
import { useAuth } from '../lib/auth-context'
import { ApiClientError } from '../lib/api-client'
import { LocalAccountError } from '../lib/local-account'

/**
 * AuthGate — 登录/注册界面。
 * 三条路径：服务端账号、只存当前浏览器的本机账号、访客试用（本地 Demo）。
 */
export default function AuthGate({ theme, onClose }: { theme: 'light' | 'dark'; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  const { login, register, loginLocal, registerLocal } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [useLocal, setUseLocal] = useState(false)
  const [form, setForm] = useState({
    phone: '',
    password: '',
    confirm: '',
    displayName: '',
  })
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((v) => ({ ...v, [key]: e.target.value }))

  function validate(): string {
    if (!/^1\d{10}$/.test(form.phone)) return '请输入正确的 11 位手机号'
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return '密码至少 8 位，且需同时包含字母和数字'
    }
    if (mode === 'register') {
      if (form.password !== form.confirm) return '两次输入的密码不一致'
      if (!form.displayName.trim()) return '请填写昵称'
    }
    return ''
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (submitting) return
    setError('')
    setHint('')
    const msg = validate()
    if (msg) {
      setError(msg)
      return
    }
    setSubmitting(true)
    try {
      if (useLocal) {
        if (mode === 'login') await loginLocal(form.phone, form.password)
        else await registerLocal(form.phone, form.password, form.displayName.trim())
      } else if (mode === 'login') {
        await login(form.phone, form.password)
      } else {
        await register(form.phone, form.password, form.displayName.trim())
      }
    } catch (e) {
      if (e instanceof LocalAccountError) {
        setError(e.message)
      } else if (e instanceof ApiClientError) {
        setError(e.message)
        if (e.status === 0 || e.status >= 500 || e.status === 404) {
          setHint('后端暂未连通。可勾选下方「使用本机账号」，先在这台浏览器里完成注册与试用。')
        }
      } else {
        // 未预期异常也要把原因显示出来，避免只看到「操作失败」无法排查
        const detail = e instanceof Error && e.message ? e.message : '未知错误'
        setError(`操作失败：${detail}`)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="lj-auth"
      data-theme={theme}
      aria-label="登录或注册"
      aria-busy={submitting}
      onCancel={(event) => {
        event.preventDefault()
        if (!submitting) onClose()
      }}
      onClick={(event) => {
        if (event.target === dialog.current && !submitting) onClose()
      }}
    >
      <form className="auth-card" onSubmit={submit}>
        <header className="auth-brand">
          <strong>留迹</strong>
          <button
            type="button"
            className="auth-close"
            disabled={submitting}
            onClick={onClose}
            aria-label="关闭"
          >
            <X size={20} />
          </button>
        </header>
        <fieldset disabled={submitting}>
          <div className="auth-tabs">
            <button
              type="button"
              aria-pressed={mode === 'login'}
              className={mode === 'login' ? 'active' : ''}
              onClick={() => {
                setMode('login')
                setError('')
                setHint('')
              }}
            >
              登录
            </button>
            <button
              type="button"
              aria-pressed={mode === 'register'}
              className={mode === 'register' ? 'active' : ''}
              onClick={() => {
                setMode('register')
                setError('')
                setHint('')
              }}
            >
              注册
            </button>
          </div>

          <div className="auth-fields">
            <label className="field">
              <span>手机号</span>
              <input
                autoFocus
                inputMode="numeric"
                placeholder="请输入 11 位手机号"
                value={form.phone}
                onChange={set('phone')}
                autoComplete="tel"
              />
            </label>
            <label className="field">
              <span>密码</span>
              <input
                type="password"
                placeholder={mode === 'login' ? '请输入密码' : '至少 8 位，含字母和数字'}
                value={form.password}
                onChange={set('password')}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              />
            </label>
            {mode === 'register' && (
              <>
                <label className="field">
                  <span>确认密码</span>
                  <input
                    type="password"
                    placeholder="再次输入密码"
                    value={form.confirm}
                    onChange={set('confirm')}
                    autoComplete="new-password"
                  />
                </label>
                <label className="field">
                  <span>昵称</span>
                  <input
                    placeholder="在留迹中如何称呼你"
                    value={form.displayName}
                    onChange={set('displayName')}
                  />
                </label>
              </>
            )}
          </div>

          <label className="auth-local-toggle">
            <input
              type="checkbox"
              checked={useLocal}
              onChange={(e) => {
                setUseLocal(e.target.checked)
                setError('')
                setHint('')
              }}
            />
            <span>
              使用本机账号<small>仅保存在当前浏览器</small>
            </span>
          </label>

          {error && (
            <p role="alert" className="auth-error">
              {error}
            </p>
          )}
          {hint && <p className="auth-hint">{hint}</p>}

          <button className="primary-button auth-submit" type="submit" disabled={submitting}>
            {submitting ? <Loader2 size={18} className="spin" /> : null}
            {useLocal
              ? mode === 'login'
                ? '本机登录'
                : '本机注册并进入'
              : mode === 'login'
                ? '登录'
                : '注册并进入'}
          </button>
        </fieldset>
      </form>
    </dialog>
  )
}
