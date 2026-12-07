// Central API client for the NestJS backend.
// Handles JWT access/refresh rotation, household header, and typed helpers.

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4100/api/v1';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface ApiUser {
  id: string;
  name: string;
  email: string;
  activeHouseholdId?: string | null;
}

export interface Household {
  id: string;
  name: string;
  timezone?: string;
  currency?: string;
  role?: string;
  memberCount?: number;
}

const TOKEN_KEY = 'sg_access_token';
const REFRESH_KEY = 'sg_refresh_token';
const HOUSEHOLD_KEY = 'sg_household_id';

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}
export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_KEY);
}
export function setTokens(t: AuthTokens) {
  localStorage.setItem(TOKEN_KEY, t.accessToken);
  localStorage.setItem(REFRESH_KEY, t.refreshToken);
}
export function clearTokens() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}
export function getHouseholdId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(HOUSEHOLD_KEY);
}
export function setHouseholdId(id: string | null) {
  if (id) localStorage.setItem(HOUSEHOLD_KEY, id);
  else localStorage.removeItem(HOUSEHOLD_KEY);
}

let refreshPromise: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    const tokens = data.tokens ?? data;
    if (tokens?.accessToken && tokens?.refreshToken) {
      setTokens(tokens);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  query?: Record<string, string | number | boolean | undefined>;
  auth?: boolean;
  _retried?: boolean;
}

export async function api<T = any>(
  path: string,
  opts: RequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, formData, query, auth = true, _retried } = opts;

  let url = `${API_BASE}${path}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }

  const headers: Record<string, string> = {};
  if (auth) {
    const token = getAccessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  const householdId = getHouseholdId();
  if (householdId) headers['x-household-id'] = householdId;

  let payload: BodyInit | undefined;
  if (formData) {
    payload = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(url, { method, headers, body: payload });

  if (res.status === 401 && auth && !_retried) {
    if (!refreshPromise) refreshPromise = tryRefresh().finally(() => (refreshPromise = null));
    const ok = await refreshPromise;
    if (ok) return api<T>(path, { ...opts, _retried: true });
    clearTokens();
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
    throw new ApiError(401, 'Session expired');
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const msg =
      (data && (data.message || data.error)) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, Array.isArray(msg) ? msg.join(', ') : String(msg));
  }

  // Unwrap common envelope shapes
  if (data && typeof data === 'object') {
    if (Array.isArray(data.data)) return data as T;
    if (data.data !== undefined && data.items === undefined) return data.data as T;
  }
  return data as T;
}

export const authApi = {
  register: (payload: {
    name: string;
    email: string;
    password: string;
    householdName?: string;
  }) => api('/auth/register', { method: 'POST', body: payload, auth: false }),
  login: (email: string, password: string) =>
    api('/auth/login', { method: 'POST', body: { email, password }, auth: false }),
  me: () => api<ApiUser>('/auth/me'),
  logout: () =>
    api('/auth/logout', {
      method: 'POST',
      body: { refreshToken: getRefreshToken() },
    }),
};

export const householdApi = {
  list: () => api<Household[]>('/households'),
  create: (name: string) =>
    api('/households', { method: 'POST', body: { name } }),
  switch: (householdId: string) =>
    api(`/households/${householdId}/switch`, { method: 'POST' }),
  invitations: () => api('/households/invitations/pending'),
  acceptInvite: (token: string) =>
    api('/households/invitations/accept', { method: 'POST', body: { token } }),
};
