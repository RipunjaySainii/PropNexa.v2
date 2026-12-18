'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthTokenResponse,
  AuthUserDto,
  LoginInput,
  LoginResponse,
} from '@propnexa/shared';
import {
  apiRequest,
  bootstrapSession,
  refreshSession,
  setAccessToken,
} from '@/lib/api-client';

interface AuthContextValue {
  user: AuthUserDto | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  applySession: (session: AuthTokenResponse) => void;
  login: (input: LoginInput) => Promise<LoginResponse>;
  logout: () => Promise<void>;
  refresh: () => Promise<AuthTokenResponse | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void bootstrapSession().then((session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setIsLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const applySession = useCallback((session: AuthTokenResponse) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
  }, []);

  const login = useCallback(
    async (input: LoginInput): Promise<LoginResponse> => {
      const response = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: input,
        skipAuth: true,
      });
      if ('mfaRequired' in response) {
        // Never keep a previous session active while an MFA challenge is pending.
        setAccessToken(null);
        setUser(null);
      } else {
        applySession(response);
      }
      return response;
    },
    [applySession],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiRequest<{ ok: true }>('/auth/logout', { method: 'POST' });
    } catch {
      // Local state must still clear even if the API is unreachable.
    }
    setAccessToken(null);
    setUser(null);
  }, []);

  const refresh = useCallback(async (): Promise<AuthTokenResponse | null> => {
    const session = await refreshSession();
    setUser(session?.user ?? null);
    return session;
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      applySession,
      login,
      logout,
      refresh,
    }),
    [user, isLoading, applySession, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
