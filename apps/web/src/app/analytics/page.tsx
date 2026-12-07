'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, Loading, fmtQty } from '@/components/ui';
import { api } from '@/lib/api';
import { AnalyticsOverview } from '@/lib/types';

function Bar({ label, value, max, suffix }: { label: string; value: number; max: number; suffix?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
        <span>{label}</span><span style={{ color: 'var(--muted)' }}>{fmtQty(value)}{suffix ?? ''}</span>
      </div>
      <div className="progress"><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [consumption, setConsumption] = useState<any>(null);
  const [spend, setSpend] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [ov, co, sp, ca] = await Promise.allSettled([
      api<AnalyticsOverview>('/analytics/overview', { query: { days } }),
      api('/analytics/consumption', { query: { days } }),
      api('/analytics/spend', { query: { days } }),
      api('/analytics/categories'),
    ]);
    if (ov.status === 'fulfilled') setOverview(ov.value);
    if (co.status === 'fulfilled') setConsumption(co.value);
    if (sp.status === 'fulfilled') setSpend(sp.value);
    if (ca.status === 'fulfilled') setCategories(Array.isArray(ca.value) ? ca.value : ca.value?.items ?? []);
    setLoading(false);
  }, [days]);

  useEffect(() => { load(); }, [load]);

  const spendRows: any[] = spend?.byStore ?? spend?.stores ?? spend?.breakdown ?? (Array.isArray(spend) ? spend : []);
  const catRows: any[] = categories;
  const maxSpend = Math.max(1, ...spendRows.map((r: any) => Number(r.totalSpend ?? r.spend ?? r.total ?? 0)));
  const maxCat = Math.max(1, ...catRows.map((r: any) => Number(r.itemCount ?? r.count ?? r.totalQuantity ?? 0)));

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span style={{ color: 'var(--muted)', fontSize: 14 }}>Period:</span>
        {[7, 30, 90].map((d) => (
          <button key={d} className={`btn sm ${days === d ? '' : 'secondary'}`} onClick={() => setDays(d)}>{d} days</button>
        ))}
      </div>

      {loading ? <Loading /> : (
        <>
          <div className="grid cols-4">
            <div className="card stat"><span className="num">{overview?.totalItems ?? '—'}</span><span className="lbl">Items tracked</span></div>
            <div className="card stat"><span className="num">{overview?.activeLotsCount ?? '—'}</span><span className="lbl">Active lots</span></div>
            <div className="card stat"><span className="num">₹{fmtQty(overview?.recordedSpend ?? 0)}</span><span className="lbl">Recorded spend</span></div>
            <div className="card stat"><span className="num">{overview?.wasteRatioPercent ?? 0}%</span><span className="lbl">Waste ratio</span></div>
          </div>

          <div className="grid cols-2">
            <Card title="Spend by store">
              {spendRows.length === 0 ? <p style={{ color: 'var(--muted)' }}>No spend data in period.</p> :
                spendRows.map((r: any, i: number) => (
                  <Bar key={i} label={r.storeName ?? r.store?.name ?? r.name ?? `Store ${i + 1}`} value={Number(r.totalSpend ?? r.spend ?? r.total ?? 0)} max={maxSpend} suffix="" />
                ))}
            </Card>
            <Card title="Inventory by category">
              {catRows.length === 0 ? <p style={{ color: 'var(--muted)' }}>No category data.</p> :
                catRows.map((r: any, i: number) => (
                  <Bar key={i} label={r.category ?? `Cat ${i + 1}`} value={Number(r.itemCount ?? r.count ?? 0)} max={maxCat} />
                ))}
            </Card>
          </div>

          <Card title="Consumption summary">
            {consumption ? (
              <pre style={{ background: 'var(--bg)', padding: 14, borderRadius: 10, overflow: 'auto', fontSize: 13 }}>{JSON.stringify(consumption, null, 2)}</pre>
            ) : <p style={{ color: 'var(--muted)' }}>No consumption data.</p>}
          </Card>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <AppShell><AnalyticsPage /></AppShell>;
}
