'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', password: '', householdName: '' });
  const [busy, setBusy] = useState(false);

  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await register({
        name: form.name,
        email: form.email,
        password: form.password,
        householdName: form.householdName || undefined,
      });
      toast('Account created!');
      router.replace('/');
    } catch (err: any) {
      toast(err?.message || 'Registration failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-logo">
          <div className="brand-mark">🧺</div>
          <span>Smart Grocery</span>
        </div>
        <h1>Create account</h1>
        <div className="sub">Set up your household kitchen in seconds.</div>
        <form onSubmit={submit}>
          <div className="form-row">
            <label>Your name</label>
            <input required minLength={2} value={form.name} onChange={set('name')} placeholder="Alice Sharma" />
          </div>
          <div className="form-row">
            <label>Email</label>
            <input type="email" required value={form.email} onChange={set('email')} placeholder="you@example.com" />
          </div>
          <div className="form-row">
            <label>Password</label>
            <input type="password" required minLength={8} value={form.password} onChange={set('password')} placeholder="Min 8 chars, upper+lower+digit" />
          </div>
          <div className="form-row">
            <label>Household name <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(optional)</span></label>
            <input value={form.householdName} onChange={set('householdName')} placeholder="Sharma Family Kitchen" />
          </div>
          <button className="btn" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </form>
        <div style={{ marginTop: 16, fontSize: 13, textAlign: 'center' }}>
          Have an account? <Link href="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
