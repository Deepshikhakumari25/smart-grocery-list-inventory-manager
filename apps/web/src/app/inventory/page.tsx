'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty, fmtDate, expiryBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { useToast } from '@/lib/toast';
import { UNITS, InventoryItem, InventoryLot, Paginated } from '@/lib/types';

function InventoryPage() {
  const { householdId } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [detail, setDetail] = useState<InventoryItem | null>(null);
  const [lots, setLots] = useState<InventoryLot[]>([]);
  const [form, setForm] = useState<any>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!householdId) return;
    if (!quiet) setLoading(true);
    try {
      const res = await api<Paginated<InventoryItem>>('/inventory/items', {
        query: { page, limit: 20, search: search || undefined, lowStock: lowOnly || undefined },
      });
      setItems(res.items ?? []);
      setTotal(res.meta?.total ?? 0);
    } catch (e: any) {
      if (!quiet) toast(e.message, 'error');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [householdId, page, search, lowOnly, toast]);

  useEffect(() => { load(); }, [load]);

  // Realtime household sync — silent refetch on inventory/receipt changes.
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

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', brand: '', barcode: '', category: 'Uncategorized', defaultUnit: 'PIECE', minStockQty: 0, shelfLifeDays: '' });
    setShowForm(true);
  };

  const openEdit = (it: InventoryItem) => {
    setEditing(it);
    setForm({
      name: it.name, brand: it.brand ?? '', barcode: it.barcode ?? '',
      category: it.category ?? 'Uncategorized', defaultUnit: it.defaultUnit,
      minStockQty: Number(it.minStockQty ?? 0), maxStockQty: it.maxStockQty ?? '',
      shelfLifeDays: it.shelfLifeDays ?? '', notes: it.notes ?? '',
    });
    setShowForm(true);
  };

  const save = async () => {
    setBusy(true);
    try {
      const payload = {
        ...form,
        minStockQty: Number(form.minStockQty) || 0,
        maxStockQty: form.maxStockQty === '' ? null : Number(form.maxStockQty),
        shelfLifeDays: form.shelfLifeDays === '' ? null : Number(form.shelfLifeDays),
      };
      if (editing) {
        await api(`/inventory/items/${editing.id}`, { method: 'PATCH', body: payload });
        toast('Item updated');
      } else {
        await api('/inventory/items', { method: 'POST', body: payload });
        toast('Item added');
      }
      setShowForm(false);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const archive = async (it: InventoryItem) => {
    if (!confirm(`Archive "${it.name}"?`)) return;
    try {
      await api(`/inventory/items/${it.id}`, { method: 'DELETE' });
      toast('Item archived');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const openDetail = async (it: InventoryItem) => {
    setDetail(it);
    try {
      const l = await api<InventoryLot[]>(`/inventory/items/${it.id}/lots`);
      setLots(Array.isArray(l) ? l : []);
    } catch { setLots([]); }
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          placeholder="Search items…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          style={{ maxWidth: 280 }}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
          <input type="checkbox" checked={lowOnly} onChange={(e) => { setLowOnly(e.target.checked); setPage(1); }} style={{ width: 'auto' }} />
          Low stock only
        </label>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={openCreate}>+ Add item</button>
      </div>

      <Card>
        {loading ? <Loading /> : items.length === 0 ? (
          <EmptyState icon="📦" text="No inventory items yet. Add your first item or import a receipt." />
        ) : (
          <table>
            <thead>
              <tr>
                <th>Item</th><th>Category</th><th>In stock</th><th>Min</th><th>Expiry</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="clickable" onClick={() => openDetail(it)}>
                  <td>
                    <strong>{it.name}</strong>
                    {it.brand && <div style={{ color: 'var(--muted)', fontSize: 12 }}>{it.brand}</div>}
                    {it.barcode && <div style={{ color: 'var(--muted)', fontSize: 11 }}>⌗ {it.barcode}</div>}
                  </td>
                  <td>{it.category}</td>
                  <td>{fmtQty(it.usableStock)} <span style={{ color: 'var(--muted)' }}>{it.defaultUnit}</span></td>
                  <td>{fmtQty(Number(it.minStockQty ?? 0))}</td>
                  <td>{it.nearestExpiryAt ? fmtDate(it.nearestExpiryAt) : '—'}</td>
                  <td>
                    {it.isLowStock ? <Badge tone="amber">Low</Badge> : <Badge tone="green">OK</Badge>}
                    {(it.expiredStock ?? 0) > 0 && <Badge tone="red"> expired</Badge>}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <button className="btn ghost sm" onClick={() => openEdit(it)}>Edit</button>{' '}
                    <button className="btn ghost sm" onClick={() => archive(it)}>Archive</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {total > 20 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 14 }}>
            <button className="btn secondary sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
            <span style={{ alignSelf: 'center', color: 'var(--muted)', fontSize: 13 }}>Page {page} / {Math.ceil(total / 20)}</span>
            <button className="btn secondary sm" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        )}
      </Card>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editing ? 'Edit item' : 'Add inventory item'} wide>
        <div className="form-grid">
          <Field label="Name *"><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Brand"><input value={form.brand ?? ''} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
          <Field label="Barcode"><input value={form.barcode ?? ''} onChange={(e) => setForm({ ...form, barcode: e.target.value })} /></Field>
          <Field label="Category"><input value={form.category ?? ''} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
          <Field label="Default unit">
            <select value={form.defaultUnit ?? 'PIECE'} onChange={(e) => setForm({ ...form, defaultUnit: e.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Shelf life (days)"><input type="number" min={1} value={form.shelfLifeDays ?? ''} onChange={(e) => setForm({ ...form, shelfLifeDays: e.target.value })} /></Field>
          <Field label="Min stock"><input type="number" step="0.001" min={0} value={form.minStockQty ?? 0} onChange={(e) => setForm({ ...form, minStockQty: e.target.value })} /></Field>
          <Field label="Max stock"><input type="number" step="0.001" min={0} value={form.maxStockQty ?? ''} onChange={(e) => setForm({ ...form, maxStockQty: e.target.value })} /></Field>
        </div>
        <Field label="Notes"><input value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn secondary" onClick={() => setShowForm(false)}>Cancel</button>
          <button className="btn" disabled={busy || !form.name} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? detail.name : ''} wide>
        {detail && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <Badge tone="blue">{detail.category}</Badge>
              <Badge tone="gray">Unit: {detail.defaultUnit}</Badge>
              {detail.barcode && <Badge tone="gray">⌗ {detail.barcode}</Badge>}
              {detail.isLowStock && <Badge tone="amber">Low stock</Badge>}
            </div>
            <p style={{ color: 'var(--muted)', marginTop: 0 }}>
              Usable stock: <strong>{fmtQty(detail.usableStock)} {detail.defaultUnit}</strong>
              {detail.nearestExpiryAt && <> · Nearest expiry: {fmtDate(detail.nearestExpiryAt)}</>}
            </p>
            <h3 style={{ fontSize: 14 }}>Lots (FEFO/FIFO)</h3>
            {lots.length === 0 ? (
              <EmptyState icon="🧂" text="No stock lots recorded yet." />
            ) : (
              <table>
                <thead><tr><th>Qty</th><th>Unit</th><th>Bought</th><th>Expiry</th><th>Cost</th><th>Status</th></tr></thead>
                <tbody>
                  {lots.map((l) => (
                    <tr key={l.id}>
                      <td>{fmtQty(l.remainingQty ?? Number(l.quantity))}</td>
                      <td>{l.unit}</td>
                      <td>{fmtDate(l.boughtAt)}</td>
                      <td>{fmtDate(l.expiryAt)}</td>
                      <td>{l.unitPrice != null ? `₹${l.unitPrice}` : '—'}</td>
                      <td>{l.isExpired ? <Badge tone="red">Expired</Badge> : expiryBadge(l.expiryAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <AddLotForm item={detail} onDone={() => { openDetail(detail); load(); }} />
          </div>
        )}
      </Modal>
    </div>
  );
}

function AddLotForm({ item, onDone }: { item: InventoryItem; onDone: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ quantity: '', expiryAt: '', unitPrice: '', notes: '' });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api(`/inventory/items/${item.id}/lots`, {
        method: 'POST',
        body: {
          quantity: Number(form.quantity),
          unit: item.defaultUnit,
          expiryAt: form.expiryAt || undefined,
          unitPrice: form.unitPrice === '' ? undefined : Number(form.unitPrice),
          notes: form.notes || undefined,
        },
      });
      toast('Lot added');
      setOpen(false);
      setForm({ quantity: '', expiryAt: '', unitPrice: '', notes: '' });
      onDone();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return <button className="btn secondary sm" style={{ marginTop: 12 }} onClick={() => setOpen(true)}>+ Add stock lot</button>;
  return (
    <div style={{ marginTop: 14, padding: 14, background: 'var(--bg)', borderRadius: 12 }}>
      <div className="form-grid">
        <Field label={`Quantity (${item.defaultUnit})`}><input type="number" step="0.001" min={0.001} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
        <Field label="Expiry date"><input type="date" value={form.expiryAt} onChange={(e) => setForm({ ...form, expiryAt: e.target.value })} /></Field>
        <Field label="Unit cost (₹)"><input type="number" step="0.01" min={0} value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} /></Field>
        <Field label="Notes"><input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn sm" disabled={busy || !form.quantity} onClick={submit}>{busy ? 'Adding…' : 'Add lot'}</button>
        <button className="btn ghost sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

export default function Page() {
  return <AppShell><InventoryPage /></AppShell>;
}
