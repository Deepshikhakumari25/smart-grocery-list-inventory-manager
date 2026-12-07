'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { useRealtime, RealtimeStatus } from '@/lib/realtime';
import { initOfflineSync, subscribeOutbox, OutboxStatus } from '@/lib/offline';
import { useToast } from '@/lib/toast';
import type { AppNotification } from '@/lib/types';

const NAV: ({ section: string } | { href: string; label: string; icon: string })[] = [
  { section: 'Overview' },
  { href: '/', label: 'Dashboard', icon: '📊' },
  { href: '/analytics', label: 'Analytics', icon: '📈' },
  { section: 'Kitchen' },
  { href: '/inventory', label: 'Inventory', icon: '📦' },
  { href: '/expiry', label: 'Expiry Alerts', icon: '⏳' },
  { href: '/grocery', label: 'Grocery Lists', icon: '🛒' },
  { href: '/suggestions', label: 'Smart Suggestions', icon: '✨' },
  { section: 'Planning' },
  { href: '/recipes', label: 'Recipes', icon: '🍳' },
  { href: '/prices', label: 'Prices', icon: '💰' },
  { href: '/stores', label: 'Stores & Aisles', icon: '🗺️' },
  { href: '/receipts', label: 'Receipts', icon: '🧾' },
  { href: '/scan', label: 'Scan Barcode', icon: '🔍' },
  { section: 'Household' },
  { href: '/notifications', label: 'Notifications', icon: '🔔' },
  { href: '/household', label: 'Household', icon: '👥' },
  { href: '/activity', label: 'Activity', icon: '🕘' },
  { href: '/settings', label: 'Settings', icon: '⚙️' },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, households, householdId, logout, switchHousehold, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [outbox, setOutbox] = useState<OutboxStatus>({ online: true, pending: 0, failed: 0 });
  const loadUnread = useRef<() => void>(() => {});

  // Offline outbox: sync on reconnect + surface pending/failed counts.
  useEffect(() => {
    initOfflineSync();
    return subscribeOutbox(setOutbox);
  }, []);

  useEffect(() => {
    if (!user) {
      if (!loading) router.replace('/login');
      return;
    }
    if (!householdId && households.length === 0) {
      // allow household creation page
    }
  }, [user, loading, householdId, households.length, router]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res: any = await api('/notifications', { query: { limit: 50 } });
        const items = res?.items ?? res ?? [];
        if (alive && Array.isArray(items)) {
          setUnread(items.filter((n: AppNotification) => !n.readAt).length);
        }
      } catch { /* offline etc. */ }
    };
    loadUnread.current = load;
    if (user) load();
    // Slow fallback poll — the primary update path is the SSE stream below.
    const t = setInterval(load, 300000);
    return () => { alive = false; clearInterval(t); };
  }, [user]);

  // Realtime: refresh the unread badge on notification/household events.
  // `realtime.resync` fires on every (re)connect, covering missed events.
  const rtStatus = useRealtime((event) => {
    if (event.type.startsWith('notifications.') || event.type === 'realtime.resync') {
      loadUnread.current();
    }
  }, { enabled: !!user && !!householdId });

  if (loading || !user) {
    return <div className="empty" style={{ minHeight: '100vh' }}>Loading…</div>;
  }

  const currentHousehold = households.find((h) => h.id === householdId);

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <div className="brand-mark">🧺</div>
          <span>Smart Grocery</span>
        </div>
        <nav className="nav">
          {NAV.map((item, i) =>
            'section' in item ? (
              <div key={i} className="nav-section">{item.section}</div>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                className={pathname === item.href ? 'active' : ''}
              >
                <span className="icon">{item.icon}</span>
                {item.label}
                {item.href === '/notifications' && unread > 0 && (
                  <span className="badge red" style={{ marginLeft: 'auto' }}>{unread}</span>
                )}
              </Link>
            ),
          )}
        </nav>
        <div className="foot">
          <div style={{ marginBottom: 8 }}>{user.name} · {user.email}</div>
          {households.length > 1 && (
            <select
              value={householdId ?? ''}
              onChange={(e) => switchHousehold(e.target.value)}
              style={{ width: '100%', marginBottom: 8, fontSize: 12, padding: '6px 8px' }}
            >
              {households.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <button className="btn ghost sm" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="burger" onClick={() => setOpen(!open)}>☰</button>
            <h1>{currentHousehold?.name ?? 'Smart Grocery'}</h1>
          </div>
          <div className="right">
            {(!outbox.online || outbox.pending > 0 || outbox.failed > 0) && (
              <span
                className="rt-status"
                title={
                  !outbox.online
                    ? 'You are offline — changes are saved locally and will sync on reconnect'
                    : outbox.failed > 0
                      ? `${outbox.failed} change(s) failed to sync`
                      : `${outbox.pending} change(s) waiting to sync`
                }
              >
                <span className={`rt-dot ${outbox.online ? 'warn' : ''}`} />
                {!outbox.online ? 'Offline' : outbox.failed > 0 ? `${outbox.failed} failed` : `${outbox.pending} pending`}
              </span>
            )}
            <span
              className="rt-status"
              title={
                rtStatus === 'live'
                  ? 'Live sync connected'
                  : rtStatus === 'reconnecting'
                    ? 'Reconnecting…'
                    : 'Offline — polling fallback active'
              }
            >
              <span
                className={`rt-dot ${rtStatus === 'live' ? 'on' : rtStatus === 'reconnecting' ? 'warn' : ''}`}
              />
              {rtStatus === 'live' ? 'Live' : rtStatus === 'reconnecting' ? 'Syncing…' : 'Offline'}
            </span>
            {households.length === 0 && (
              <button className="btn sm" onClick={() => router.push('/household')}>Create household</button>
            )}
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
