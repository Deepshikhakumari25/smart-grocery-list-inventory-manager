'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty } from '@/components/ui';
import { api } from '@/lib/api';
import { enqueueMutation } from '@/lib/offline';
import { useRealtime } from '@/lib/realtime';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { UNITS, GroceryList, GroceryEntry, InventoryItem, Paginated } from '@/lib/types';

function EntryRow({ entry, listId, onChanged }: { entry: GroceryEntry; listId: string; onChanged: () => void }) {
  const toast = useToast();
  const label = entry.item?.name ?? entry.customText ?? 'Item';
  const pending = entry.status === 'PENDING';

  const toggle = async () => {
    const desired = !entry.checked;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      // Queue the absolute checked state — idempotent on replay.
      await enqueueMutation({
        method: 'PATCH',
        path: `/grocery-lists/${listId}/entries/${entry.id}/check`,
        body: { checked: desired },
      });
      toast('Saved locally — will sync when you\'re back online');
      return;
    }
    try {
      await api(`/grocery-lists/${listId}/entries/${entry.id}/check`, {
        method: 'PATCH', body: { checked: desired },
      });
      onChanged();
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const remove = async () => {
    try {
      await api(`/grocery-lists/${listId}/entries/${entry.id}`, { method: 'DELETE' });
      onChanged();
    } catch (e: any) { toast(e.message, 'error'); }
  };
  const receive = async () => {
    try {
      await api(`/grocery-lists/${listId}/entries/${entry.id}/receive`, { method: 'POST', body: {} });
      toast('Received into inventory');
      onChanged();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className={`check-item ${entry.checked ? 'done' : ''}`}>
      <button className="box" onClick={toggle} style={{ border: 'none', cursor: 'pointer' }}>
        {entry.checked ? '✓' : ''}
      </button>
      <div style={{ flex: 1 }}>
        <div className={entry.checked ? 'txt' : ''}>
          <strong>{label}</strong>
          {entry.category && <span style={{ color: 'var(--muted)' }}> · {entry.category}</span>}
        </div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
          {fmtQty(Number(entry.quantity))} {entry.unit}
          {entry.source && entry.source !== 'MANUAL' && <> · <Badge tone="blue">{entry.source.replace(/_/g, ' ')}</Badge></>}
          {entry.neededBy && <> · needed by {new Date(entry.neededBy).toLocaleDateString()}</>}
        </div>
      </div>
      {pending && (
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" onClick={receive}>Receive</button>
          <button className="btn ghost sm" onClick={remove}>✕</button>
        </div>
      )}
      {!pending && <Badge tone={entry.status === 'PURCHASED' ? 'green' : 'gray'}>{entry.status}</Badge>}
    </div>
  );
}

function ListDetail({ listId }: { listId: string }) {
  const toast = useToast();
  const [list, setList] = useState<GroceryList | null>(null);
  const [entries, setEntries] = useState<GroceryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ text: '', quantity: 1, unit: 'PIECE' as any, itemId: '' });
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);

  const { householdId } = useAuth();
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const l: any = await api(`/grocery-lists/${listId}`);
      setList(l);
      const ents = l.entries ?? l.groceryEntries ?? [];
      setEntries(Array.isArray(ents) ? ents : []);
    } catch (e: any) { if (!quiet) toast(e.message, 'error'); }
    finally { if (!quiet) setLoading(false); }
  }, [listId, toast]);

  useEffect(() => { load(); }, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useRealtime((event) => {
    if (
      event.type.startsWith('grocery.') ||
      event.type.startsWith('inventory.') ||
      event.type === 'realtime.resync'
    ) {
      loadRef.current(true);
    }
  }, { householdId });

  const openAdd = async () => {
    setShowAdd(true);
    try {
      const res = await api<Paginated<InventoryItem>>('/inventory/items', { query: { limit: 100 } });
      setItems(res.items ?? []);
    } catch { setItems([]); }
  };

  const quickAdd = async () => {
    if (!form.text.trim()) return;
    setBusy(true);
    const payload = { text: form.text.trim(), quantity: Number(form.quantity) || 1, unit: form.unit };
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueMutation({
          method: 'POST',
          path: `/grocery-lists/${listId}/quick-add`,
          body: payload,
        });
        toast('Saved locally — will sync when you\'re back online');
      } else {
        await api(`/grocery-lists/${listId}/quick-add`, { method: 'POST', body: payload });
        toast('Added to list');
      }
      setShowAdd(false);
      setForm({ text: '', quantity: 1, unit: 'PIECE', itemId: '' });
      if (navigator.onLine) load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const addItem = async () => {
    if (!form.itemId) return;
    setBusy(true);
    try {
      const it = items.find((i) => i.id === form.itemId);
      await api(`/grocery-lists/${listId}/entries`, {
        method: 'POST',
        body: {
          itemId: form.itemId,
          quantity: Number(form.quantity) || 1,
          unit: form.unit,
          mergeDuplicates: true,
        },
      });
      toast(`${it?.name ?? 'Item'} added`);
      setShowAdd(false);
      setForm({ text: '', quantity: 1, unit: 'PIECE', itemId: '' });
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const receiveAll = async () => {
    try {
      await api(`/grocery-lists/${listId}/receive-purchased`, { method: 'POST', body: {} });
      toast('All purchased items received into inventory');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  if (loading) return <Loading />;
  if (!list) return <EmptyState icon="🛒" text="List not found" />;

  const pending = entries.filter((e) => e.status === 'PENDING');
  const done = entries.filter((e) => e.status !== 'PENDING');

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>{list.name}</h2>
        <Badge tone={list.status === 'ACTIVE' ? 'green' : 'blue'}>{list.status}</Badge>
        <div style={{ flex: 1 }} />
        <button className="btn secondary" onClick={openAdd}>+ Add item</button>
        {pending.length > 0 && <button className="btn" onClick={receiveAll}>Receive all purchased</button>}
      </div>

      <Card>
        {entries.length === 0 ? (
          <EmptyState icon="🛒" text="List is empty. Add items manually, quick-add text, or apply smart suggestions." />
        ) : (
          <>
            {pending.map((e) => <EntryRow key={e.id} entry={e} listId={listId} onChanged={load} />)}
            {done.length > 0 && (
              <>
                <div className="nav-section">Completed</div>
                {done.map((e) => <EntryRow key={e.id} entry={e} listId={listId} onChanged={load} />)}
              </>
            )}
          </>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add to list">
        <div className="tabs">
          <button className="active">Quick add</button>
        </div>
        <Field label="Item from inventory">
          <select value={form.itemId} onChange={(e) => setForm({ ...form, itemId: e.target.value })}>
            <option value="">— choose item —</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.category})</option>)}
          </select>
        </Field>
        <div className="form-grid">
          <Field label="Or custom text"><input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder="e.g. Paper towels" /></Field>
          <Field label="Quantity"><input type="number" min={0.001} step="0.001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} /></Field>
          <Field label="Unit">
            <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as any })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn secondary" onClick={() => setShowAdd(false)}>Cancel</button>
          <button className="btn secondary" disabled={busy || !form.itemId} onClick={addItem}>Add item</button>
          <button className="btn" disabled={busy || !form.text.trim()} onClick={quickAdd}>{busy ? 'Adding…' : 'Quick add'}</button>
        </div>
      </Modal>
    </div>
  );
}

export default function Page() {
  const params = useParams();
  const listId = params.id as string;
  return <AppShell><ListDetail listId={listId} /></AppShell>;
}
