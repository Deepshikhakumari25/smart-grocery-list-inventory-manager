'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from 'react';
import {
  ApiError,
  ApiUser,
  AuthTokens,
  Household,
  api,
  authApi,
  clearTokens,
  getAccessToken,
  getHouseholdId,
  setHouseholdId,
  setTokens,
} from './api';

interface AuthState {
  user: ApiUser | null;
  households: Household[];
  householdId: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    name: string;
    email: string;
    password: string;
    householdName?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshHouseholds: () => Promise<void>;
  switchHousehold: (id: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [householdId, setHouseholdIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshHouseholds = useCallback(async () => {
    try {
      const list = await api<Household[]>('/households');
      setHouseholds(Array.isArray(list) ? list : []);
    } catch {
      setHouseholds([]);
    }
  }, []);

  const bootstrapAttempts = useRef(0);

  const bootstrap = useCallback(async () => {
    if (!getAccessToken()) {
      setLoading(false);
      return;
    }
    try {
      const me = await authApi.me();
      setUser(me);
      await refreshHouseholds();
      const stored = getHouseholdId();
      const active =
        stored ||
        (me as any).activeHouseholdId ||
        (Array.isArray((me as any).households) && (me as any).households[0]?.id) ||
        null;
      if (active) {
        setHouseholdIdState(active);
        setHouseholdId(active);
      }
      bootstrapAttempts.current = 0;
      setLoading(false);
    } catch (e) {
      // Only drop the session on a definitive auth failure (401). Transient
      // network/server errors (including requests aborted by navigation) get
      // a couple of retries before giving up — tokens are preserved either way.
      if (e instanceof ApiError && e.status === 401) {
        clearTokens();
        bootstrapAttempts.current = 0;
        setLoading(false);
      } else if (bootstrapAttempts.current < 2) {
        bootstrapAttempts.current += 1;
        setTimeout(() => bootstrap(), 2500);
      } else {
        setLoading(false);
      }
    }
  }, [refreshHouseholds]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res: any = await authApi.login(email, password);
      const tokens: AuthTokens = {
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      };
      setTokens(tokens);
      setUser(res.user);
      await refreshHouseholds();
      const first = res.user?.activeHouseholdId;
      if (first) {
        setHouseholdIdState(first);
        setHouseholdId(first);
      }
    },
    [refreshHouseholds],
  );

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      householdName?: string;
    }) => {
      const res: any = await authApi.register(payload);
      const tokens: AuthTokens = {
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      };
      setTokens(tokens);
      setUser(res.user);
      await refreshHouseholds();
      const first = res.user?.activeHouseholdId;
      if (first) {
        setHouseholdIdState(first);
        setHouseholdId(first);
      }
    },
    [refreshHouseholds],
  );

  const switchHousehold = useCallback(async (id: string) => {
    await api(`/households/${id}/switch`, { method: 'POST' });
    setHouseholdIdState(id);
    setHouseholdId(id);
    window.location.reload();
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      /* ignore */
    }
    clearTokens();
    setUser(null);
    setHouseholds([]);
    setHouseholdIdState(null);
    window.location.href = '/login';
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        households,
        householdId,
        loading,
        login,
        register,
        logout,
        refreshHouseholds,
        switchHousehold,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
