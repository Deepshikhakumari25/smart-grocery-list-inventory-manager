'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading } from '@/components/ui';
import { api } from '@/lib/api';
import { ActivityEntry, Paginated } from '@/lib/types';

const actionLabel = (a: string) => a.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function ActivityPage() {
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<Paginated<ActivityEntry> | ActivityEntry[]>('/activity', { query: { limit: 100 } });
      setItems(Array.isArray(res) ? res : res.items ?? []);
    } catch { setItems([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <Card title="Household activity">
      {loading ? <Loading /> : items.length === 0 ? (
        <EmptyState icon="🕘" text="No activity recorded yet." />
      ) : (
        items.map((a) => (
          <div key={a.id} className="check-item">
            <div style={{ flex: 1 }}>
              <Badge tone="blue">{a.entityType}</Badge>{' '}
              <strong>{actionLabel(a.action)}</strong>
              {a.actor?.name && <span style={{ color: 'var(--muted)' }}> by {a.actor.name}</span>}
              {a.metadata && typeof a.metadata === 'object' && (
                <div style={{ color: 'var(--muted)', fontSize: 12 }}>{JSON.stringify(a.metadata).slice(0, 120)}</div>
              )}
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 12, whiteSpace: 'nowrap' }}>
              {new Date(a.createdAt).toLocaleString()}
            </span>
          </div>
        ))
      )}
    </Card>
  );
}

export default function Page() {
  return <AppShell><ActivityPage /></AppShell>;
}
