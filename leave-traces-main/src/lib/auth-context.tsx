import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { client, clearTokens, onUnauthorized, setTokens } from './api-client';

export interface AuthUser {
  id: string;
  phone: string;
  displayName: string;
  major: string;
  bio: string;
  role: 'member' | 'class_admin' | 'school_admin';
  classId: string | null;
}

type AuthStatus = 'loading' | 'authenticated' | 'guest';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  login: (phone: string, password: string) => Promise<void>;
  register: (phone: string, password: string, displayName: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AUTH_KEY = 'liuji-auth';

const AuthContext = createContext<AuthContextValue | null>(null);

function persist(access: string, refresh: string) {
  localStorage.setItem(AUTH_KEY, JSON.stringify({ access, refresh }));
}
function dropPersist() {
  localStorage.removeItem(AUTH_KEY);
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
      setUser(null);
      setStatus('guest');
    });
  }, []);

  // 启动时恢复登录态
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const raw = localStorage.getItem(AUTH_KEY);
      if (raw) {
        try {
          const tokens = JSON.parse(raw) as { access: string; refresh: string };
          setTokens(tokens.access, tokens.refresh);
          const me = await client.get<AuthUser>('/auth/me');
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
      if (!cancelled) setStatus('guest');
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (phone: string, password: string) => {
    const data = await client.post<AuthResponse>('/auth/login', { phone, password });
    setUser(applyAuthResponse(data));
    setStatus('authenticated');
  }, []);

  const register = useCallback(
    async (phone: string, password: string, displayName: string) => {
      const data = await client.post<AuthResponse>('/auth/register', {
        phone,
        password,
        displayName,
      });
      setUser(applyAuthResponse(data));
      setStatus('authenticated');
    },
    [],
  );

  const logout = useCallback(async () => {
    const refresh = readPersistedRefresh();
    try {
      if (refresh) await client.post('/auth/logout', { refreshToken: refresh });
    } catch {
      // 即使服务端撤销失败，本地也要清理
    }
    clearTokens();
    dropPersist();
    setUser(null);
    setStatus('guest');
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await client.get<AuthUser>('/auth/me');
    setUser(me);
  }, []);

  return (
    <AuthContext.Provider value={{ status, user, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
