'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty, fmtDate } from '@/components/ui';
import { api } from '@/lib/api';
import { useToast } from '@/lib/toast';
import { UNITS, InventoryItem, Store, PriceHistoryEntry, Paginated } from '@/lib/types';

function PricesPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'record' | 'history' | 'compare'>('record');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [itemId, setItemId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [history, setHistory] = useState<PriceHistoryEntry[]>([]);
  const [compareItem, setCompareItem] = useState('');
  const [compare, setCompare] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ price: '', quantity: '1', unit: 'PIECE', recordedAt: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.allSettled([
      api<Paginated<InventoryItem>>('/inventory/items', { query: { limit: 100 } }),
      api<Store[]>('/stores'),
    ]).then(([it, st]) => {
      if (it.status === 'fulfilled') setItems(it.value.items ?? []);
      if (st.status === 'fulfilled') setStores(Array.isArray(st.value) ? st.value : []);
    });
  }, []);

  const record = async () => {
    if (!itemId || !storeId || !form.price) { toast('Item, store and price are required', 'error'); return; }
    setBusy(true);
    try {
      await api('/prices', {
        method: 'POST',
        body: {
          itemId, storeId,
          price: Number(form.price),
          quantity: Number(form.quantity) || 1,
          unit: form.unit,
          recordedAt: form.recordedAt || undefined,
          source: 'MANUAL',
        },
      });
      toast('Price recorded');
      setForm({ price: '', quantity: '1', unit: 'PIECE', recordedAt: '' });
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const loadHistory = useCallback(async () => {
    if (!itemId) return;
    setLoading(true);
    try {
      const res = await api<any>(`/prices/items/${itemId}/history`, { query: { limit: 50 } });
      setHistory(res?.items ?? (Array.isArray(res) ? res : []));
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [itemId, toast]);

  useEffect(() => { if (tab === 'history') loadHistory(); }, [tab, loadHistory]);

  const loadCompare = async () => {
    if (!compareItem) return;
    setLoading(true);
    try {
      setCompare(await api(`/prices/items/${compareItem}/compare`));
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="tabs">
        <button className={tab === 'record' ? 'active' : ''} onClick={() => setTab('record')}>Record price</button>
        <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>Price history</button>
        <button className={tab === 'compare' ? 'active' : ''} onClick={() => setTab('compare')}>Compare stores</button>
      </div>

      {tab === 'record' && (
        <Card title="Record a purchase price">
          <div className="form-grid">
            <Field label="Item">
              <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
                <option value="">— choose item —</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </Field>
            <Field label="Store">
              <select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                <option value="">— choose store —</option>
                {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Price (₹)"><input type="number" step="0.01" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
            <Field label="Quantity"><input type="number" step="0.001" min={0.001} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
            <Field label="Unit">
              <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as any })}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
            <Field label="Date"><input type="date" value={form.recordedAt} onChange={(e) => setForm({ ...form, recordedAt: e.target.value })} /></Field>
          </div>
          <button className="btn" disabled={busy} onClick={record}>{busy ? 'Saving…' : 'Record price'}</button>
          {stores.length === 0 && <p style={{ color: 'var(--muted)', fontSize: 13 }}>No stores yet — add stores in Household → Stores.</p>}
        </Card>
      )}

      {tab === 'history' && (
        <Card title="Price history"
          action={
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }}>
              <option value="">— choose item —</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          }>
          {!itemId ? <EmptyState icon="💰" text="Select an item to see its price history." /> : loading ? <Loading /> : history.length === 0 ? (
            <EmptyState icon="💰" text="No price records for this item yet." />
          ) : (
            <table>
              <thead><tr><th>Date</th><th>Store</th><th>Price</th><th>Qty</th><th>Unit</th></tr></thead>
              <tbody>
                {history.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDate(p.recordedAt)}</td>
                    <td>{p.store?.name ?? '—'}</td>
                    <td><strong>₹{fmtQty(Number(p.price))}</strong></td>
                    <td>{fmtQty(Number(p.quantity ?? 1))}</td>
                    <td>{p.unit ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {tab === 'compare' && (
        <Card title="Compare prices across stores"
          action={
            <div style={{ display: 'flex', gap: 8 }}>
              <select value={compareItem} onChange={(e) => setCompareItem(e.target.value)} style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }}>
                <option value="">— choose item —</option>
                {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <button className="btn sm" onClick={loadCompare} disabled={!compareItem || loading}>Compare</button>
            </div>
          }>
          {!compare ? <EmptyState icon="🏪" text="Pick an item and compare its prices across stores." /> : loading ? <Loading /> : (
            <pre style={{ background: 'var(--bg)', padding: 14, borderRadius: 10, overflow: 'auto', fontSize: 13 }}>{JSON.stringify(compare, null, 2)}</pre>
          )}
        </Card>
      )}
    </div>
  );
}

export default function Page() {
  return <AppShell><PricesPage /></AppShell>;
}
