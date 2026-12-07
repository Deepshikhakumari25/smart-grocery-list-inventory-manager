'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { Store, StoreAisle, StoreItemMapping, InventoryItem, Paginated } from '@/lib/types';

function StoreFormModal({
  store, onClose, onSaved,
}: { store: Store | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: store?.name ?? '', location: store?.location ?? '' });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      if (store) {
        await api(`/stores/${store.id}`, { method: 'PATCH', body: { name: form.name.trim(), location: form.location.trim() || null } });
      } else {
        await api('/stores', { method: 'POST', body: { name: form.name.trim(), location: form.location.trim() || undefined } });
      }
      toast(store ? 'Store updated' : 'Store created');
      onSaved();
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={store ? 'Edit store' : 'New store'}>
      <Field label="Store name *">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. FreshMart Superstore" />
      </Field>
      <Field label="Location / address">
        <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. MG Road, Sector 14" />
      </Field>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy || !form.name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Modal>
  );
}

function AisleFormModal({
  storeId, aisle, onClose, onSaved,
}: { storeId: string; aisle: StoreAisle | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: aisle?.name ?? '', sortOrder: aisle?.sortOrder ?? 0 });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      if (aisle) {
        await api(`/stores/${storeId}/aisles/${aisle.id}`, { method: 'PATCH', body: { name: form.name.trim(), sortOrder: Number(form.sortOrder) || 0 } });
      } else {
        await api(`/stores/${storeId}/aisles`, { method: 'POST', body: { name: form.name.trim(), sortOrder: Number(form.sortOrder) || 0 } });
      }
      toast(aisle ? 'Aisle updated' : 'Aisle added');
      onSaved();
      onClose();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title={aisle ? 'Edit aisle' : 'New aisle'}>
      <Field label="Aisle name *">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Dairy & Chilled" />
      </Field>
      <Field label="Sort order">
        <input type="number" min={0} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} />
      </Field>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy || !form.name.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Modal>
  );
}

function MapItemModal({
  store, onClose, onSaved,
}: { store: Store; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<InventoryItem[]>([]);
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [aisleId, setAisleId] = useState('');
  const [storeSku, setStoreSku] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!search.trim()) { setResults([]); return; }
    const t = setTimeout(async () => {
      try {
        const res = await api<Paginated<InventoryItem>>('/inventory/items', { query: { search: search.trim(), limit: 8 } });
        setResults(res.items ?? []);
      } catch { setResults([]); }
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await api(`/stores/${store.id}/items/${selected.id}/aisle`, {
        method: 'PUT',
        body: {
          aisleId: aisleId || null,
          storeSku: storeSku.trim() || undefined,
          notes: notes.trim() || undefined,
        },
      });
      toast(`Mapped "${selected.name}"`);
      onSaved();
      setSelected(null);
      setSearch('');
      setResults([]);
      setAisleId('');
      setStoreSku('');
      setNotes('');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title="Map item to aisle">
      <Field label="Search inventory item">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type an item name…" autoFocus />
      </Field>
      {results.length > 0 && (
        <div className="card" style={{ maxHeight: 180, overflow: 'auto', marginBottom: 10 }}>
          {results.map((it) => (
            <button key={it.id} className="btn ghost sm" style={{ display: 'block', width: '100%', textAlign: 'left', marginBottom: 4 }}
              onClick={() => setSelected(it)}>
              {it.name} <span style={{ color: 'var(--muted)' }}>· {it.category}</span>
            </button>
          ))}
        </div>
      )}
      {selected && (
        <>
          <div style={{ marginBottom: 10 }}>
            <Badge tone="blue">{selected.name}</Badge>
          </div>
          <Field label="Aisle">
            <select value={aisleId} onChange={(e) => setAisleId(e.target.value)}>
              <option value="">— No aisle —</option>
              {(store.aisles ?? []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Store SKU">
            <input value={storeSku} onChange={(e) => setStoreSku(e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Notes">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
          </Field>
        </>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
        <button className="btn ghost" onClick={onClose}>Close</button>
        <button className="btn" disabled={busy || !selected} onClick={save}>{busy ? 'Saving…' : 'Save mapping'}</button>
      </div>
    </Modal>
  );
}

function StoresPage() {
  const { householdId } = useAuth();
  const toast = useToast();
  const [stores, setStores] = useState<Store[]>([]);
  const [selected, setSelected] = useState<Store | null>(null);
  const [loading, setLoading] = useState(true);
  const [showStoreForm, setShowStoreForm] = useState(false);
  const [editingStore, setEditingStore] = useState<Store | null>(null);
  const [editingAisle, setEditingAisle] = useState<StoreAisle | null | 'new'>(null);
  const [showMap, setShowMap] = useState(false);
  const [mapFilter, setMapFilter] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    try {
      const res = await api<Store[]>('/stores');
      const list = Array.isArray(res) ? res : [];
      setStores(list);
      setSelected((cur) => (cur ? list.find((s) => s.id === cur.id) ?? list[0] ?? null : list[0] ?? null));
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [householdId, toast]);

  const loadDetail = useCallback(async (storeId: string) => {
    try {
      const detail = await api<Store>(`/stores/${storeId}`);
      setSelected(detail);
      setStores((xs) => xs.map((s) => (s.id === storeId ? { ...s, ...detail } : s)));
    } catch (e: any) { toast(e.message, 'error'); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (selected?.id) loadDetail(selected.id); }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const deleteStore = async (s: Store) => {
    if (!window.confirm(`Delete "${s.name}" and all its aisles/mappings?`)) return;
    setBusy(true);
    try {
      await api(`/stores/${s.id}`, { method: 'DELETE' });
      toast('Store deleted');
      setSelected(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const deleteAisle = async (a: StoreAisle) => {
    if (!selected) return;
    if (!window.confirm(`Delete aisle "${a.name}"? Mapped items become unmapped.`)) return;
    try {
      await api(`/stores/${selected.id}/aisles/${a.id}`, { method: 'DELETE' });
      toast('Aisle deleted');
      loadDetail(selected.id);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const unmapItem = async (m: StoreItemMapping) => {
    if (!selected) return;
    try {
      await api(`/stores/${selected.id}/items/${m.itemId}/aisle`, { method: 'PUT', body: { aisleId: null } });
      toast('Item unmapped');
      loadDetail(selected.id);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const mappings = (selected?.itemMappings ?? []).filter((m) =>
    !mapFilter || (m.item?.name ?? '').toLowerCase().includes(mapFilter.toLowerCase()),
  );

  return (
    <AppShell>
      <div className="grid" style={{ gap: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <p style={{ color: 'var(--muted)', margin: 0 }}>
            Manage stores and their physical aisle layouts to organize shopping by store section.
          </p>
          <button className="btn" onClick={() => { setEditingStore(null); setShowStoreForm(true); }}>+ New store</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) 2fr', gap: 16 }} className="stores-layout">
          {/* Store list */}
          <Card title={`Stores (${stores.length})`}>
            {loading ? <Loading /> : stores.length === 0 ? (
              <EmptyState icon="🏪" text="No stores yet. Add your preferred supermarkets to track prices and plan aisle-by-aisle shopping." />
            ) : (
              stores.map((s) => (
                <div
                  key={s.id}
                  className={`check-item ${selected?.id === s.id ? 'done' : ''}`}
                  style={{ cursor: 'pointer', padding: '10px 8px', borderRadius: 8, background: selected?.id === s.id ? 'var(--brand-soft, #f0fdf4)' : 'transparent' }}
                  onClick={() => setSelected(s)}
                >
                  <div style={{ flex: 1 }}>
                    <strong>{s.name}</strong>
                    {s.location && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.location}</div>}
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      {(s.aisles?.length ?? s._count?.aisles ?? 0)} aisles · {s._count?.itemMappings ?? s.itemMappings?.length ?? 0} mapped items
                    </div>
                  </div>
                  <Badge tone="blue">{s._count?.priceHistory ? `${s._count.priceHistory} prices` : ''}</Badge>
                </div>
              ))
            )}
          </Card>

          {/* Store detail */}
          {!selected ? (
            <Card><EmptyState icon="🗺️" text="Select a store to manage its aisles and item mappings." /></Card>
          ) : (
            <div style={{ display: 'grid', gap: 16 }}>
              <Card
                title={selected.name}
                action={
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn ghost sm" onClick={() => { setEditingStore(selected); setShowStoreForm(true); }}>Edit</button>
                    <button className="btn ghost sm" onClick={() => deleteStore(selected)} disabled={busy}>Delete</button>
                  </div>
                }
              >
                {selected.location && <p style={{ color: 'var(--muted)', marginTop: -8 }}>{selected.location}</p>}
              </Card>

              <Card
                title="Aisles"
                action={<button className="btn sm" onClick={() => setEditingAisle('new')}>+ Add aisle</button>}
              >
                {(selected.aisles ?? []).length === 0 ? (
                  <EmptyState icon="🧭" text="No aisles yet. Add sections like 'Produce', 'Dairy', 'Bakery' to mirror the store layout." />
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {(selected.aisles ?? []).map((a) => (
                      <div key={a.id} className="badge-row" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#f1f5f9', borderRadius: 999, padding: '6px 12px', fontSize: 13 }}>
                        <span>{a.name}</span>
                        <button className="btn ghost sm" style={{ padding: '0 6px' }} onClick={() => setEditingAisle(a)}>✎</button>
                        <button className="btn ghost sm" style={{ padding: '0 6px' }} onClick={() => deleteAisle(a)}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card
                title={`Item → aisle mappings (${mappings.length})`}
                action={
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input placeholder="Filter items…" value={mapFilter} onChange={(e) => setMapFilter(e.target.value)} style={{ width: 160, fontSize: 13, padding: '6px 10px' }} />
                    <button className="btn sm" onClick={() => setShowMap(true)}>+ Map item</button>
                  </div>
                }
              >
                {mappings.length === 0 ? (
                  <EmptyState icon="🔗" text="No items mapped yet. Map inventory items to aisles to build a store-by-store shopping route." />
                ) : (
                  <table>
                    <thead>
                      <tr><th>Item</th><th>Category</th><th>Aisle</th><th>Store SKU</th><th></th></tr>
                    </thead>
                    <tbody>
                      {mappings.map((m) => (
                        <tr key={m.id}>
                          <td><strong>{m.item?.name ?? m.itemId.slice(0, 8)}</strong></td>
                          <td style={{ color: 'var(--muted)' }}>{m.item?.category ?? '—'}</td>
                          <td>{m.aisle ? <Badge tone="green">{m.aisle.name}</Badge> : <Badge tone="gray">unassigned</Badge>}</td>
                          <td style={{ color: 'var(--muted)', fontSize: 13 }}>{m.storeSku ?? '—'}</td>
                          <td><button className="btn ghost sm" onClick={() => unmapItem(m)}>Unmap</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>

      {showStoreForm && (
        <StoreFormModal store={editingStore} onClose={() => setShowStoreForm(false)} onSaved={() => { load(); if (editingStore) loadDetail(editingStore.id); }} />
      )}
      {editingAisle !== null && selected && (
        <AisleFormModal
          storeId={selected.id}
          aisle={editingAisle === 'new' ? null : editingAisle}
          onClose={() => setEditingAisle(null)}
          onSaved={() => { loadDetail(selected.id); load(); }}
        />
      )}
      {showMap && selected && (
        <MapItemModal store={selected} onClose={() => setShowMap(false)} onSaved={() => { loadDetail(selected.id); load(); }} />
      )}
    </AppShell>
  );
}

export default StoresPage;
