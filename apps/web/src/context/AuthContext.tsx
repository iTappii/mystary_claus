import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { apiRequest, setStoredToken } from '../lib/api';
import { setLocale } from '../lib/i18n';
import { getTelegramInitData, isTelegramMiniApp } from '../lib/telegram';

export interface AuthUser {
  id: string;
  email: string | null;
  telegramUsername: string | null;
  telegramLinked: boolean;
  displayName: string;
  avatarUrl: string | null;
  locale: 'ru' | 'kk' | 'en';
  createdAt: string;
}

interface AuthResponse {
  token: string;
  user: AuthUser;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  setSession: (token: string, user: AuthUser) => void;
  refreshUser: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (input: {
    email: string;
    password: string;
    displayName: string;
    avatarUrl?: string;
    locale?: 'ru' | 'kk' | 'en';
  }) => Promise<void>;
  updateProfile: (input: {
    displayName?: string;
    avatarUrl?: string | null;
    locale?: 'ru' | 'kk' | 'en';
  }) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const applyUser = useCallback((u: AuthUser | null) => {
    setUser(u);
    if (u?.locale && ['ru', 'kk', 'en'].includes(u.locale)) {
      setLocale(u.locale);
    }
  }, []);

  const setSession = useCallback(
    (token: string, u: AuthUser) => {
      setStoredToken(token);
      applyUser(u);
    },
    [applyUser],
  );

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser }>('/api/me');
      applyUser(data.user);
    } catch {
      setStoredToken(null);
      setUser(null);
    }
  }, [applyUser]);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        // If running inside Telegram Mini App, try seamless TMA auth first
        if (isTelegramMiniApp()) {
          const initData = getTelegramInitData();
          if (initData) {
            try {
              const res = await apiRequest<AuthResponse>('/api/auth/telegram/webapp', {
                method: 'POST',
                body: JSON.stringify({ initData }),
              });
              if (active) {
                setSession(res.token, res.user);
                return;
              }
            } catch {
              // Fall back to existing cookie/token if TMA auth fails
            }
          }
        }

        const data = await apiRequest<{ user: AuthUser }>('/api/me');
        if (active) applyUser(data.user);
      } catch {
        if (active) {
          setStoredToken(null);
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, [applyUser, setSession]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(res.token, res.user);
    },
    [setSession],
  );

  const registerWithEmail = useCallback(
    async (input: {
      email: string;
      password: string;
      displayName: string;
      avatarUrl?: string;
      locale?: 'ru' | 'kk' | 'en';
    }) => {
      const res = await apiRequest<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      setSession(res.token, res.user);
    },
    [setSession],
  );

  const updateProfile = useCallback(
    async (input: {
      displayName?: string;
      avatarUrl?: string | null;
      locale?: 'ru' | 'kk' | 'en';
    }) => {
      const res = await apiRequest<{ user: AuthUser }>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify(input),
      });
      applyUser(res.user);
    },
    [applyUser],
  );

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setStoredToken(null);
    setUser(null);
  }, []);

  const deleteAccount = useCallback(async () => {
    await apiRequest('/api/me', { method: 'DELETE' });
    setStoredToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        setSession,
        refreshUser,
        loginWithEmail,
        registerWithEmail,
        updateProfile,
        logout,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
