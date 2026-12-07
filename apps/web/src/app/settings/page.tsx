'use client';

import { useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Field } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';

function SettingsPage() {
  const { user, households, householdId, switchHousehold } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ name: user?.name ?? '' });
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);

  const saveProfile = async () => {
    setBusy(true);
    try {
      await api('/users/me', { method: 'PATCH', body: { name: profile.name } });
      toast('Profile updated');
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const changePassword = async () => {
    if (pw.next !== pw.confirm) { toast('Passwords do not match', 'error'); return; }
    setBusy(true);
    try {
      await api('/users/me/change-password', {
        method: 'POST',
        body: { currentPassword: pw.current, newPassword: pw.next },
      });
      toast('Password changed');
      setPw({ current: '', next: '', confirm: '' });
    } catch (e: any) { toast(e instanceof ApiError ? e.message : 'Failed', 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid" style={{ gap: 16, maxWidth: 720 }}>
      <Card title="Profile">
        <Field label="Display name"><input value={profile.name} onChange={(e) => setProfile({ name: e.target.value })} /></Field>
        <Field label="Email"><input value={user?.email ?? ''} disabled /></Field>
        <button className="btn" disabled={busy || !profile.name} onClick={saveProfile}>Save profile</button>
      </Card>

      <Card title="Change password">
        <Field label="Current password"><input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="New password"><input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
          <Field label="Confirm new password"><input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        </div>
        <button className="btn" disabled={busy || !pw.current || !pw.next} onClick={changePassword}>Change password</button>
      </Card>

      <Card title="Households">
        {households.length === 0 ? <p style={{ color: 'var(--muted)' }}>No households.</p> : (
          <div className="grid" style={{ gap: 8 }}>
            {households.map((h) => (
              <div key={h.id} className="check-item">
                <div style={{ flex: 1 }}>
                  <strong>{h.name}</strong>
                  {h.id === householdId && <span className="badge green" style={{ marginLeft: 8 }}>active</span>}
                </div>
                {h.id !== householdId && (
                  <button className="btn secondary sm" onClick={() => switchHousehold(h.id)}>Switch</button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="PWA & offline">
        <p style={{ color: 'var(--muted)', fontSize: 14, marginTop: 0 }}>
          Smart Grocery is an installable PWA. In production builds a service worker caches pages and read-only API data for offline use;
          mutations queue locally and sync when connectivity returns.
        </p>
        {'serviceWorker' in navigator && (
          <button
            className="btn secondary sm"
            onClick={async () => {
              const reg = await navigator.serviceWorker.ready.catch(() => null);
              toast(reg ? 'Service worker active' : 'Service worker not active yet (hard-refresh once)');
            }}
          >
            Check service worker
          </button>
        )}
      </Card>
    </div>
  );
}

export default function Page() {
  return <AppShell><SettingsPage /></AppShell>;
}
