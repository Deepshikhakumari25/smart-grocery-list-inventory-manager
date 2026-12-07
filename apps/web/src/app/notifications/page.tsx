'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { useRealtime } from '@/lib/realtime';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { AppNotification, NotificationPreferences, Paginated } from '@/lib/types';

const typeTone = (t: string) =>
  t.includes('EXPIR') ? 'red' : t.includes('LOW') || t.includes('RESTOCK') ? 'amber' : t.includes('DIGEST') ? 'blue' : 'gray';

function NotificationsPage() {
  const toast = useToast();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [showPrefs, setShowPrefs] = useState(false);

  const { householdId } = useAuth();
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api<Paginated<AppNotification> | AppNotification[]>('/notifications', { query: { limit: 100 } });
      setItems(Array.isArray(res) ? res : res.items ?? []);
    } catch (e: any) { if (!quiet) toast(e.message, 'error'); }
    finally { if (!quiet) setLoading(false); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useRealtime((event) => {
    if (event.type.startsWith('notifications.') || event.type === 'realtime.resync') {
      loadRef.current(true);
    }
  }, { householdId });

  const markRead = async (n: AppNotification) => {
    try {
      await api(`/notifications/${n.id}/read`, { method: 'PATCH' });
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)));
    } catch { /* noop */ }
  };

  const markAll = async () => {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const evaluate = async () => {
    try {
      const res: any = await api('/notifications/evaluate', { method: 'POST' });
      toast(`Evaluation complete${res?.created ? ` — ${res.created} new` : ''}`);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const openPrefs = async () => {
    setShowPrefs(true);
    try {
      setPrefs(await api<NotificationPreferences>('/notifications/preferences'));
    } catch { setPrefs(null); }
  };

  const savePrefs = async () => {
    if (!prefs) return;
    try {
      await api('/notifications/preferences', { method: 'PUT', body: prefs });
      toast('Preferences saved');
      setShowPrefs(false);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const unread = items.filter((n) => !n.readAt).length;

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button className="btn secondary sm" onClick={evaluate}>▶ Evaluate rules now</button>
        <button className="btn secondary sm" onClick={markAll} disabled={unread === 0}>Mark all read</button>
        <button className="btn sm" onClick={openPrefs}>⚙ Preferences</button>
      </div>

      <Card>
        {loading ? <Loading /> : items.length === 0 ? (
          <EmptyState icon="🔔" text="No notifications. Run 'Evaluate rules now' to generate expiry & low-stock alerts." />
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className="check-item"
              style={{ cursor: 'pointer', background: n.readAt ? undefined : '#f0fdf4' }}
              onClick={() => !n.readAt && markRead(n)}
            >
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Badge tone={typeTone(n.type)}>{n.type.replace(/_/g, ' ')}</Badge>
                  {!n.readAt && <span className="badge red">new</span>}
                </div>
                <strong style={{ display: 'block', marginTop: 4 }}>{n.title}</strong>
                {n.body && <div style={{ color: 'var(--muted)', fontSize: 13 }}>{n.body}</div>}
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 12, whiteSpace: 'nowrap' }}>
                {new Date(n.createdAt).toLocaleString()}
              </span>
            </div>
          ))
        )}
      </Card>

      <Modal open={showPrefs} onClose={() => setShowPrefs(false)} title="Notification preferences">
        {prefs ? (
          <div>
            {([
              ['expiryAlertsEnabled', 'Expiry alerts'],
              ['lowStockEnabled', 'Low stock alerts'],
              ['restockSuggestionsEnabled', 'Restock suggestions'],
              ['dailyDigestEnabled', 'Daily digest'],
            ] as const).map(([k, label]) => (
              <div key={k} className="form-row">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={!!prefs[k]}
                    onChange={(e) => setPrefs({ ...prefs, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              </div>
            ))}
            <div className="form-grid">
              <Field label="Expiry days ahead"><input type="number" min={1} max={30} value={prefs.expiryDaysAhead} onChange={(e) => setPrefs({ ...prefs, expiryDaysAhead: Number(e.target.value) })} /></Field>
              <Field label="Digest hour (UTC)"><input type="number" min={0} max={23} value={prefs.digestHourUtc} onChange={(e) => setPrefs({ ...prefs, digestHourUtc: Number(e.target.value) })} /></Field>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn secondary" onClick={() => setShowPrefs(false)}>Cancel</button>
              <button className="btn" onClick={savePrefs}>Save</button>
            </div>
          </div>
        ) : <Loading />}
      </Modal>
    </div>
  );
}

export default function Page() {
  return <AppShell><NotificationsPage /></AppShell>;
}
