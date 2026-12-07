'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRealtime } from '@/lib/realtime';
import { useToast } from '@/lib/toast';
import { GroceryList, Paginated } from '@/lib/types';

function GroceryLists() {
  const { householdId } = useAuth();
  const toast = useToast();
  const [lists, setLists] = useState<GroceryList[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!householdId) return;
    if (!quiet) setLoading(true);
    try {
      const res = await api<Paginated<GroceryList> | GroceryList[]>('/grocery-lists', { query: { limit: 50 } });
      setLists(Array.isArray(res) ? res : res.items ?? []);
    } catch (e: any) { if (!quiet) toast(e.message, 'error'); }
    finally { if (!quiet) setLoading(false); }
  }, [householdId, toast]);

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

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const l: any = await api('/grocery-lists', { method: 'POST', body: { name: name.trim() } });
      toast('List created');
      setShowCreate(false);
      setName('');
      window.location.href = `/grocery/${l.id ?? l.groceryList?.id}`;
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const setStatus = async (l: GroceryList, status: string) => {
    try {
      await api(`/grocery-lists/${l.id}`, { method: 'PATCH', body: { status } });
      toast(`List ${status.toLowerCase()}`);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => setShowCreate(true)}>+ New list</button>
      </div>
      <Card>
        {loading ? <Loading /> : lists.length === 0 ? (
          <EmptyState icon="🛒" text="No grocery lists yet. Create one for your next shop." />
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Status</th><th>Items</th><th>Updated</th><th></th></tr></thead>
            <tbody>
              {lists.map((l) => (
                <tr key={l.id} className="clickable" onClick={() => (window.location.href = `/grocery/${l.id}`)}>
                  <td><strong>{l.name}</strong></td>
                  <td><Badge tone={l.status === 'ACTIVE' ? 'green' : l.status === 'COMPLETED' ? 'blue' : 'gray'}>{l.status}</Badge></td>
                  <td>{l._count?.entries ?? l.entries?.length ?? '—'}</td>
                  <td>{l.updatedAt ? new Date(l.updatedAt).toLocaleDateString() : '—'}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {l.status === 'ACTIVE' && (
                      <button className="btn ghost sm" onClick={() => setStatus(l, 'COMPLETED')}>Complete</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="New grocery list">
        <Field label="List name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekly Essentials" autoFocus /></Field>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn secondary" onClick={() => setShowCreate(false)}>Cancel</button>
          <button className="btn" disabled={busy || !name.trim()} onClick={create}>{busy ? 'Creating…' : 'Create'}</button>
        </div>
      </Modal>
    </div>
  );
}

export default function Page() {
  return <AppShell><GroceryLists /></AppShell>;
}
