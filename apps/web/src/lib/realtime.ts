'use client';

// Realtime household sync via Server-Sent Events.
//
// A single EventSource connection is maintained per active household. EventSource
// cannot send Authorization headers, so the short-lived access token is passed
// as a `?token=` query param (it is never logged or persisted by the client).
// On disconnect EventSource auto-reconnects; on (re)connect we emit a synthetic
// `realtime.resync` event so screens refetch REST state — REST remains the
// source of truth and covers any events missed while offline.

import { useEffect, useRef, useState } from 'react';
import { API_BASE, getAccessToken, getHouseholdId, getRefreshToken } from './api';

export interface RealtimeEvent {
  type: string;
  householdId: string;
  entity?: string;
  entityId?: string;
  data?: Record<string, unknown>;
  at: string;
}

export type RealtimeStatus = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'offline';

type Listener = (event: RealtimeEvent) => void;

const listeners = new Set<Listener>();
const statusListeners = new Set<(s: RealtimeStatus) => void>();

let source: EventSource | null = null;
let currentHousehold: string | null = null;
let status: RealtimeStatus = 'idle';
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 1000;
const MAX_RETRY_DELAY = 30_000;

function setStatus(next: RealtimeStatus) {
  if (status === next) return;
  status = next;
  statusListeners.forEach((l) => l(next));
}

async function refreshAccessToken(): Promise<boolean> {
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
      localStorage.setItem('sg_access_token', tokens.accessToken);
      localStorage.setItem('sg_refresh_token', tokens.refreshToken);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function closeSource() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (source) {
    source.close();
    source = null;
  }
}

function scheduleReconnect() {
  if (retryTimer || !currentHousehold || listeners.size === 0) return;
  setStatus('reconnecting');
  const household = currentHousehold;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (household) connect(household);
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
}

function connect(householdId: string) {
  closeSource();
  currentHousehold = householdId;
  const token = getAccessToken();
  if (!token || typeof window === 'undefined') {
    setStatus('offline');
    return;
  }

  setStatus(retryDelay > 1000 ? 'reconnecting' : 'connecting');
  const url =
    `${API_BASE}/realtime/stream?householdId=${encodeURIComponent(householdId)}` +
    `&token=${encodeURIComponent(token)}`;

  const es = new EventSource(url);
  source = es;

  es.onopen = () => {
    retryDelay = 1000;
    setStatus('live');
    // Reconcile missed events: REST is the source of truth.
    dispatch({
      type: 'realtime.resync',
      householdId,
      at: new Date().toISOString(),
    });
  };

  es.onmessage = (msg) => {
    try {
      const event = JSON.parse(msg.data) as RealtimeEvent;
      // Ping heartbeats are ignored by subscribers.
      if (event.type === 'ping') return;
      listeners.forEach((l) => {
        try {
          l(event);
        } catch {
          /* listener errors must not break the stream */
        }
      });
    } catch {
      /* malformed frame — ignore */
    }
  };

  es.onerror = async () => {
    // EventSource auto-retries, but an expired token yields a permanent 401.
    // Refresh once and reconnect with the new token; otherwise keep retrying.
    const hadToken = !!getAccessToken();
    es.close();
    if (source === es) source = null;
    if (hadToken && (await refreshAccessToken())) {
      connect(householdId);
      return;
    }
    scheduleReconnect();
  };
}

/** Ensure a connection exists for the given household (idempotent). */
export function ensureRealtime(householdId: string | null): void {
  if (typeof window === 'undefined' || !householdId) return;
  if (currentHousehold === householdId && source) return;
  connect(householdId);
}

export function disconnectRealtime(): void {
  currentHousehold = null;
  closeSource();
  setStatus('idle');
}

export function subscribeRealtime(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) disconnectRealtime();
  };
}

export function onRealtimeStatus(listener: (s: RealtimeStatus) => void): () => void {
  statusListeners.add(listener);
  listener(status);
  return () => statusListeners.delete(listener);
}

function dispatch(event: RealtimeEvent) {
  listeners.forEach((l) => {
    try {
      l(event);
    } catch {
      /* ignore */
    }
  });
}

/**
 * React hook: subscribe to realtime household events.
 * Pass a handler; it is re-registered when `handler` identity changes.
 * Returns the current connection status for optional UI indicators.
 */
export function useRealtime(
  handler: (event: RealtimeEvent) => void,
  opts: { householdId?: string | null; enabled?: boolean } = {},
): RealtimeStatus {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const [status, setStatusState] = useState<RealtimeStatus>('idle');

  const householdId = opts.householdId ?? getHouseholdId();
  const enabled = opts.enabled ?? true;

  useEffect(() => {
    const unsubStatus = onRealtimeStatus(setStatusState);
    const unsubEvents = subscribeRealtime((e) => handlerRef.current(e));
    if (enabled && householdId) ensureRealtime(householdId);
    return () => {
      unsubStatus();
      unsubEvents();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId, enabled]);

  return status;
}
