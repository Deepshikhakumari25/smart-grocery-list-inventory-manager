'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, fmtQty } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { useAuth } from '@/lib/auth';
import { ExpiryBuckets, ExpiringLotInfo } from '@/lib/types';

function ExpiryPage() {
  const { householdId } = useAuth();
  const [buckets, setBuckets] = useState<ExpiryBuckets | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const b = await api<ExpiryBuckets>('/suggestions/expiring');
      setBuckets(b);
    } catch { if (!quiet) setBuckets(null); }
    finally { if (!quiet) setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useRealtime((event) => {
    if (
      event.type.startsWith('inventory.') ||
      event.type.startsWith('receipt.') ||
      event.type === 'realtime.resync'
    ) {
      loadRef.current(true);
    }
  }, { householdId });

  const Row = ({ l }: { l: ExpiringLotInfo }) => (
    <tr>
      <td><strong>{l.itemName}</strong><div style={{ color: 'var(--muted)', fontSize: 12 }}>{l.category}</div></td>
      <td>{fmtQty(l.remainingQty)} {l.unit}</td>
      <td>{new Date(l.expiryAt).toLocaleDateString()}</td>
      <td>
        {l.daysUntilExpiry <= 0
          ? <Badge tone="red">Expired {-Math.ceil(l.daysUntilExpiry)}d ago</Badge>
          : <Badge tone={l.daysUntilExpiry <= 1 ? 'red' : l.daysUntilExpiry <= 3 ? 'amber' : 'blue'}>
              {l.daysUntilExpiry < 1 ? 'Today' : `${Math.ceil(l.daysUntilExpiry)}d left`}
            </Badge>}
      </td>
    </tr>
  );

  const Section = ({ title, tone, items }: { title: string; tone: string; items: ExpiringLotInfo[] }) =>
    items.length === 0 ? null : (
      <Card title={`${title} (${items.length})`}>
        <table>
          <thead><tr><th>Item</th><th>Qty</th><th>Expiry</th><th>Status</th></tr></thead>
          <tbody>{items.map((l) => <Row key={l.lotId} l={l} />)}</tbody>
        </table>
      </Card>
    );

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <p style={{ color: 'var(--muted)', margin: 0 }}>FEFO expiry tracking across all stock lots (next 7 days + already expired).</p>
        <button className="btn secondary sm" onClick={() => load()}>Refresh</button>
      </div>
      {loading ? <Loading /> : !buckets ||
        (buckets.expired.length + buckets.within1Day.length + buckets.within3Days.length + buckets.within7Days.length === 0) ? (
        <Card><EmptyState icon="🎉" text="Nothing expiring soon. Nice planning!" /></Card>
      ) : (
        <>
          <Section title="🔴 Expired" tone="red" items={buckets.expired} />
          <Section title="⏰ Within 1 day" tone="red" items={buckets.within1Day} />
          <Section title="📅 Within 3 days" tone="amber" items={buckets.within3Days} />
          <Section title="🗓 Within 7 days" tone="blue" items={buckets.within7Days} />
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <AppShell><ExpiryPage /></AppShell>;
}
