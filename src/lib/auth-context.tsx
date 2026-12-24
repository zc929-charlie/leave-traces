import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { client, clearTokens, onUnauthorized, setTokens } from './api-client';
import {
  LOCAL_SCOPE_PREFIX,
  clearLocalSession,
  loginLocalAccount,
  readLocalSession,
  registerLocalAccount,
  startLocalSession,
  type LocalAccount,
} from './local-account';
import { setStorageScope } from './storage-scope';
import { pullState, startStateSync, stopStateSync } from './state-sync';

/** 服务端账号的本地缓存作用域：按用户隔离，登录后与 /state 同步 */
export function remoteScope(userId: string) {
  return `remote-${userId}`;
}

export interface AuthUser {
  id: string;
  phone: string;
  displayName: string;
  major: string;
  bio: string;
  role: 'member' | 'class_admin' | 'school_admin';
  classId: string | null;
}

/** guest：访客试用；local：只存当前浏览器的本机账号；authenticated：服务端账号。 */
type AuthStatus = 'loading' | 'authenticated' | 'guest' | 'local';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  login: (phone: string, password: string) => Promise<void>;
  register: (phone: string, password: string, displayName: string) => Promise<void>;
  loginLocal: (phone: string, password: string) => Promise<void>;
  registerLocal: (phone: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

function localToUser(account: LocalAccount): AuthUser {
  return {
    id: account.id,
    phone: account.phone,
    displayName: account.displayName,
    major: '本机账号',
    bio: '',
    role: 'member',
    classId: null,
  };
}

const AUTH_KEY = 'liuji-auth';

const AuthContext = createContext<AuthContextValue | null>(null);

function persist(access: string, refresh: string) {
  try {
    localStorage.setItem(AUTH_KEY, JSON.stringify({ access, refresh }));
  } catch {
    // 存储不可用时仅当前会话有效
  }
}
function dropPersist() {
  try {
    localStorage.removeItem(AUTH_KEY);
  } catch {
    // 忽略存储异常
  }
}
function readPersistedRefresh(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    return raw ? (JSON.parse(raw) as { refresh?: string }).refresh ?? null : null;
  } catch {
    return null;
  }
}

interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}
function applyAuthResponse(data: AuthResponse): AuthUser {
  setTokens(data.accessToken, data.refreshToken);
  persist(data.accessToken, data.refreshToken);
  return data.user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  // 会话失效（refresh 也失败）时回退访客
  useEffect(() => {
    onUnauthorized(() => {
      clearTokens();
      dropPersist();
      stopStateSync();
      setStorageScope('guest');
      setUser(null);
      setStatus('guest');
    });
  }, []);

  // 启动时恢复登录态：先试服务端会话，再试本机账号，最后进入访客
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(AUTH_KEY);
      } catch {
        raw = null;
      }
      if (raw) {
        try {
          const tokens = JSON.parse(raw) as { access: string; refresh: string };
          setTokens(tokens.access, tokens.refresh);
          const me = await client.get<AuthUser>('/auth/me');
          setStorageScope(remoteScope(me.id));
          startStateSync();
          await pullState();
          if (!cancelled) {
            setUser(me);
            setStatus('authenticated');
          }
          return;
        } catch {
          clearTokens();
          dropPersist();
        }
      }
      const local = readLocalSession();
      if (local) {
        setStorageScope(`${LOCAL_SCOPE_PREFIX}${local.id}`);
        if (!cancelled) {
          setUser(localToUser(local));
          setStatus('local');
        }
        return;
      }
      setStorageScope('guest');
      if (!cancelled) setStatus('guest');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const enterRemote = useCallback(async (data: AuthResponse) => {
    const me = applyAuthResponse(data);
    setStorageScope(remoteScope(me.id));
    startStateSync();
    await pullState();
    setUser(me);
    setStatus('authenticated');
  }, []);

  const login = useCallback(
    async (phone: string, password: string) => {
      const data = await client.post<AuthResponse>('/auth/login', { phone, password });
      await enterRemote(data);
    },
    [enterRemote],
  );

  const register = useCallback(
    async (phone: string, password: string, displayName: string) => {
      const data = await client.post<AuthResponse>('/auth/register', {
        phone,
        password,
        displayName,
      });
      await enterRemote(data);
    },
    [enterRemote],
  );

  const loginLocal = useCallback(async (phone: string, password: string) => {
    const account = await loginLocalAccount(phone, password);
    startLocalSession(account);
    setUser(localToUser(account));
    setStatus('local');
  }, []);

  const registerLocal = useCallback(async (phone: string, password: string, displayName: string) => {
    const account = await registerLocalAccount({ phone, password, displayName });
    setUser(localToUser(account));
    setStatus('local');
  }, []);

  const logout = useCallback(async () => {
    const refresh = readPersistedRefresh();
    try {
      if (refresh) await client.post('/auth/logout', { refreshToken: refresh });
    } catch {
      // 即使服务端撤销失败，本地也要清理
    }
    clearTokens();
    dropPersist();
    stopStateSync();
    clearLocalSession();
    setStorageScope('guest');
    setUser(null);
    setStatus('guest');
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await client.get<AuthUser>('/auth/me');
    setUser(me);
  }, []);

  return (
    <AuthContext.Provider value={{ status, user, login, register, loginLocal, registerLocal, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
