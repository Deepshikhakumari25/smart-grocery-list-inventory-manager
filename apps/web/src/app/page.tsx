'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { AnalyticsOverview, ExpiryBuckets, LowStockSuggestion, GroceryList, AppNotification } from '@/lib/types';
import { fmtQty } from '@/components/ui';

function Dashboard() {
  const { householdId } = useAuth();
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [expiry, setExpiry] = useState<ExpiryBuckets | null>(null);
  const [lowStock, setLowStock] = useState<LowStockSuggestion[]>([]);
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!householdId) { setLoading(false); return; }
    let alive = true;
    (async () => {
      const [ov, ex, ls, gl, nt] = await Promise.allSettled([
        api<AnalyticsOverview>('/analytics/overview', { query: { days: 30 } }),
        api<ExpiryBuckets>('/suggestions/expiring'),
        api<LowStockSuggestion[]>('/suggestions/low-stock'),
        api<any>('/grocery-lists', { query: { status: 'ACTIVE', limit: 5 } }),
        api<any>('/notifications', { query: { limit: 6 } }),
      ]);
      if (!alive) return;
      if (ov.status === 'fulfilled') setOverview(ov.value);
      if (ex.status === 'fulfilled') setExpiry(ex.value);
      if (ls.status === 'fulfilled') setLowStock(Array.isArray(ls.value) ? ls.value : []);
      if (gl.status === 'fulfilled') {
        const d = gl.value;
        setLists(d?.items ?? (Array.isArray(d) ? d : []));
      }
      if (nt.status === 'fulfilled') {
        const d = nt.value;
        setNotifications(d?.items ?? (Array.isArray(d) ? d : []));
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [householdId]);

  if (loading) return <Loading />;

  const expiringSoon = expiry
    ? [...expiry.expired, ...expiry.within1Day, ...expiry.within3Days]
    : [];

  return (
    <div className="grid" style={{ gap: 20 }}>
      <div className="grid cols-4">
        <div className="card stat"><span className="num">{overview?.totalItems ?? '—'}</span><span className="lbl">Inventory items</span></div>
        <div className="card stat"><span className="num" style={{ color: 'var(--warn)' }}>{overview?.lowStockItemsCount ?? '—'}</span><span className="lbl">Low stock</span></div>
        <div className="card stat"><span className="num" style={{ color: 'var(--danger)' }}>{overview?.expiringWithin7DaysCount ?? '—'}</span><span className="lbl">Expiring ≤7d</span></div>
        <div className="card stat"><span className="num">₹{fmtQty(overview?.recordedSpend ?? 0)}</span><span className="lbl">Spend (30d)</span></div>
      </div>

      <div className="grid cols-2">
        <Card title="⚡ Needs attention" action={<Link href="/suggestions" className="btn ghost sm">View all</Link>}>
          {lowStock.length === 0 && expiringSoon.length === 0 ? (
            <EmptyState icon="✅" text="Everything looks good — no low stock or urgent expiries." />
          ) : (
            <div>
              {lowStock.slice(0, 4).map((s) => (
                <div key={s.itemId} className="check-item">
                  <div style={{ flex: 1 }}>
                    <strong>{s.name}</strong> <span style={{ color: 'var(--muted)' }}>· {s.usableStock} {s.defaultUnit} left</span>
                  </div>
                  <Badge tone="amber">Low stock</Badge>
                </div>
              ))}
              {expiringSoon.slice(0, 4).map((l) => (
                <div key={l.lotId} className="check-item">
                  <div style={{ flex: 1 }}>
                    <strong>{l.itemName}</strong> <span style={{ color: 'var(--muted)' }}>· {l.remainingQty} {l.unit}</span>
                  </div>
                  <Badge tone={l.daysUntilExpiry <= 0 ? 'red' : 'amber'}>
                    {l.daysUntilExpiry <= 0 ? 'Expired' : `${Math.ceil(l.daysUntilExpiry)}d left`}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="🛒 Active grocery lists" action={<Link href="/grocery" className="btn ghost sm">Manage</Link>}>
          {lists.length === 0 ? (
            <EmptyState icon="🛒" text="No active lists. Create one to start planning." />
          ) : (
            lists.map((l) => (
              <div key={l.id} className="check-item">
                <div style={{ flex: 1 }}>
                  <Link href={`/grocery/${l.id}`}><strong>{l.name}</strong></Link>
                  <div style={{ color: 'var(--muted)', fontSize: 12 }}>
                    {l._count?.entries ?? l.entries?.length ?? 0} items
                  </div>
                </div>
                <Badge tone="green">{l.status}</Badge>
              </div>
            ))
          )}
        </Card>
      </div>

      <Card title="🔔 Recent notifications" action={<Link href="/notifications" className="btn ghost sm">All</Link>}>
        {notifications.length === 0 ? (
          <EmptyState icon="🔕" text="No notifications yet." />
        ) : (
          notifications.map((n) => (
            <div key={n.id} className="check-item">
              <div style={{ flex: 1 }}>
                <strong>{n.title}</strong>
                {n.body && <div style={{ color: 'var(--muted)', fontSize: 13 }}>{n.body}</div>}
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>{new Date(n.createdAt).toLocaleDateString()}</span>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}

export default function Page() {
  return (
    <AppShell>
      <Dashboard />
    </AppShell>
  );
}
