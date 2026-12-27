import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { AuthProvider, remoteScope, useAuth } from './lib/auth-context'
import { setStorageScope } from './lib/storage-scope'
import { registerServiceWorker } from './lib/local-notify'

// 免费本地通知：注册 Service Worker（失败静默，不影响主功能）
if (import.meta.env.PROD) void registerServiceWorker()

/**
 * 账号切换时更新本地数据作用域，App 内只重建账号相关内容。
 * 访客与每个本机账号互不可见；服务端账号不读本地记录。
 */
function Root() {
  const { status, user } = useAuth()
  const scope =
    status === 'local' && user
      ? `acct-${user.id}`
      : status === 'authenticated' && user
        ? remoteScope(user.id)
        : 'guest'
  setStorageScope(scope)
  return <App />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Root />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
