'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { Store } from '@/lib/types';

interface Member { userId: string; role: string; user?: { name: string; email: string }; name?: string; email?: string }
interface Invitation { id: string; email: string; role: string; status: string; expiresAt?: string; token?: string }

function HouseholdPage() {
  const { householdId, user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<'members' | 'invitations' | 'stores' | 'settings'>('members');
  const [detail, setDetail] = useState<any>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [newStore, setNewStore] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!householdId) { if (!quiet) setLoading(false); return; }
    if (!quiet) setLoading(true);
    const [h, s] = await Promise.allSettled([
      api(`/households/${householdId}`),
      api<Store[]>('/stores'),
    ]);
    if (h.status === 'fulfilled') setDetail(h.value);
    if (s.status === 'fulfilled') setStores(Array.isArray(s.value) ? s.value : []);
    if (!quiet) setLoading(false);
  }, [householdId]);

  useEffect(() => { load(); }, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useRealtime((event) => {
    if (event.type.startsWith('household.') || event.type === 'realtime.resync') {
      loadRef.current(true);
    }
  }, { householdId });

  const members: Member[] = detail?.members ?? detail?.household?.members ?? [];
  const invitations: Invitation[] = detail?.invitations ?? [];

  const invite = async () => {
    if (!inviteEmail) return;
    setBusy(true);
    try {
      await api(`/households/${householdId}/invitations`, {
        method: 'POST', body: { email: inviteEmail, role: inviteRole },
      });
      toast('Invitation sent');
      setInviteEmail('');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const revoke = async (inv: Invitation) => {
    try {
      await api(`/households/${householdId}/invitations/${inv.id}`, { method: 'DELETE' });
      toast('Invitation revoked');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const changeRole = async (m: Member, role: string) => {
    try {
      await api(`/households/${householdId}/members/${m.userId}/role`, { method: 'PATCH', body: { role } });
      toast('Role updated');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const removeMember = async (m: Member) => {
    if (!confirm(`Remove ${m.user?.name ?? m.user?.email ?? 'member'}?`)) return;
    try {
      await api(`/households/${householdId}/members/${m.userId}`, { method: 'DELETE' });
      toast('Member removed');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const addStore = async () => {
    if (!newStore.trim()) return;
    setBusy(true);
    try {
      await api('/stores', { method: 'POST', body: { name: newStore.trim() } });
      toast('Store added');
      setNewStore('');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const removeStore = async (s: Store) => {
    if (!confirm(`Delete store "${s.name}"?`)) return;
    try {
      await api(`/stores/${s.id}`, { method: 'DELETE' });
      toast('Store deleted');
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="tabs">
        <button className={tab === 'members' ? 'active' : ''} onClick={() => setTab('members')}>Members</button>
        <button className={tab === 'invitations' ? 'active' : ''} onClick={() => setTab('invitations')}>Invitations</button>
        <button className={tab === 'stores' ? 'active' : ''} onClick={() => setTab('stores')}>Stores</button>
        <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Household</button>
      </div>

      {loading ? <Loading /> : (
        <>
          {tab === 'members' && (
            <Card title="Household members">
              {members.length === 0 ? <EmptyState icon="👥" text="No members found." /> : (
                <table>
                  <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.userId}>
                        <td><strong>{m.user?.name ?? m.name ?? '—'}</strong></td>
                        <td>{m.user?.email ?? m.email ?? '—'}</td>
                        <td>
                          {m.userId === user?.id ? <Badge tone="green">{m.role} (you)</Badge> : (
                            <select value={m.role} onChange={(e) => changeRole(m, e.target.value)} style={{ width: 'auto', fontSize: 13, padding: '4px 8px' }}>
                              <option value="OWNER">OWNER</option>
                              <option value="ADMIN">ADMIN</option>
                              <option value="MEMBER">MEMBER</option>
                            </select>
                          )}
                        </td>
                        <td>{m.userId !== user?.id && <button className="btn ghost sm" onClick={() => removeMember(m)}>Remove</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          {tab === 'invitations' && (
            <Card title="Invite members"
              action={
                <div style={{ display: 'flex', gap: 8 }}>
                  <input placeholder="email@example.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} style={{ width: 220, fontSize: 13 }} />
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} style={{ width: 'auto', fontSize: 13, padding: '6px 8px' }}>
                    <option value="MEMBER">Member</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                  <button className="btn sm" disabled={busy || !inviteEmail} onClick={invite}>Invite</button>
                </div>
              }>
              {invitations.length === 0 ? <EmptyState icon="✉️" text="No pending invitations." /> : (
                <table>
                  <thead><tr><th>Email</th><th>Role</th><th>Status</th><th>Expires</th><th></th></tr></thead>
                  <tbody>
                    {invitations.map((inv) => (
                      <tr key={inv.id}>
                        <td>{inv.email}</td>
                        <td>{inv.role}</td>
                        <td><Badge tone={inv.status === 'PENDING' ? 'amber' : 'gray'}>{inv.status}</Badge></td>
                        <td>{inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString() : '—'}</td>
                        <td>{inv.status === 'PENDING' && <button className="btn ghost sm" onClick={() => revoke(inv)}>Revoke</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          {tab === 'stores' && (
            <Card title="Stores"
              action={<div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Store name" value={newStore} onChange={(e) => setNewStore(e.target.value)} style={{ width: 200, fontSize: 13 }} />
                <button className="btn sm" disabled={busy || !newStore.trim()} onClick={addStore}>+ Add</button>
              </div>}>
              {stores.length === 0 ? <EmptyState icon="🏪" text="No stores yet. Add supermarkets for price comparison." /> : (
                <table>
                  <thead><tr><th>Name</th><th>Location</th><th></th></tr></thead>
                  <tbody>
                    {stores.map((s) => (
                      <tr key={s.id}>
                        <td><strong>{s.name}</strong></td>
                        <td>{(s as any).location ?? '—'}</td>
                        <td><button className="btn ghost sm" onClick={() => removeStore(s)}>Delete</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          {tab === 'settings' && (
            <Card title="Household settings">
              <div className="form-grid">
                <Field label="Name"><input value={detail?.name ?? detail?.household?.name ?? ''} disabled /></Field>
                <Field label="Timezone"><input value={detail?.timezone ?? detail?.household?.timezone ?? 'UTC'} disabled /></Field>
                <Field label="Currency"><input value={detail?.currency ?? detail?.household?.currency ?? 'USD'} disabled /></Field>
              </div>
              <p style={{ color: 'var(--muted)', fontSize: 13 }}>
                Household renaming and member management are available via API; settings shown read-only here.
              </p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

export default function Page() {
  return <AppShell><HouseholdPage /></AppShell>;
}
