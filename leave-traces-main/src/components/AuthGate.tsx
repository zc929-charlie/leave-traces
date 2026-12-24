import { useState } from 'react';
import type { FormEvent } from 'react';
import { Aperture, Loader2, ShieldCheck, UserRound } from 'lucide-react';
import { useAuth } from '../lib/auth-context';
import { ApiClientError } from '../lib/api-client';

/**
 * AuthGate — 登录/注册界面。
 * 登录成功后由认证上下文自动切换；也可选择访客模式体验本地 Demo。
 */
export default function AuthGate({ onGuest }: { onGuest: () => void }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({
    phone: '',
    password: '',
    confirm: '',
    displayName: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((v) => ({ ...v, [key]: e.target.value }));

  function validate(): string {
    if (!/^1\d{10}$/.test(form.phone)) return '请输入正确的 11 位手机号';
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)) {
      return '密码至少 8 位，且需同时包含字母和数字';
    }
    if (mode === 'register') {
      if (form.password !== form.confirm) return '两次输入的密码不一致';
      if (!form.displayName.trim()) return '请填写昵称';
    }
    return '';
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const msg = validate();
    if (msg) {
      setError(msg);
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(form.phone, form.password);
      } else {
        await register(form.phone, form.password, form.displayName.trim());
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : '操作失败，请稍后再试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-gate">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <span className="brand-mark"><Aperture size={26} strokeWidth={1.7} /></span>
          <div><strong>留迹</strong><small>LIUJI · 校园成长档案</small></div>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => { setMode('login'); setError(''); }}
          >
            <UserRound size={16} />登录
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'active' : ''}
            onClick={() => { setMode('register'); setError(''); }}
          >
            注册新账号
          </button>
        </div>

        <div className="auth-fields">
          <label className="field">
            <span>手机号</span>
            <input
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
              placeholder="至少 8 位，含字母和数字"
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

        {error && <p className="auth-error">{error}</p>}

        <button className="primary-button auth-submit" type="submit" disabled={submitting}>
          {submitting ? <Loader2 size={18} className="spin" /> : null}
          {mode === 'login' ? '登录' : '注册并进入'}
        </button>

        <button type="button" className="auth-guest" onClick={onGuest}>
          <ShieldCheck size={16} />
          先以访客身份体验本地 Demo（数据仅存当前浏览器）
        </button>
      </form>
    </div>
  );
}
