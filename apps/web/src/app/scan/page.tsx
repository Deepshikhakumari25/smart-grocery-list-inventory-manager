'use client';

import { useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Modal, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { useToast } from '@/lib/toast';
import { UNITS } from '@/lib/types';

interface LookupResult {
  found?: boolean;
  barcode?: string;
  format?: string;
  name?: string | null;
  brand?: string | null;
  category?: string | null;
  defaultUnit?: string | null;
  allowManualEntry?: boolean;
  provider?: string;
}

function ScanPage() {
  const toast = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manual, setManual] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [correctOpen, setCorrectOpen] = useState(false);
  const [form, setForm] = useState({ name: '', brand: '', category: '', defaultUnit: 'PIECE', upsert: false });

  const lookup = async (code: string) => {
    const clean = code.replace(/\D/g, '');
    if (clean.length < 8) { toast('Enter a valid EAN-13/UPC-A/EAN-8 barcode', 'error'); return; }
    setBusy(true);
    try {
      const res = await api<LookupResult>(`/barcode/lookup/${clean}`);
      setResult(res);
      setForm({
        name: res.name ?? '', brand: res.brand ?? '', category: res.category ?? '',
        defaultUnit: res.defaultUnit ?? 'PIECE', upsert: false,
      });
    } catch (e: any) {
      toast(e.message, 'error');
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      scanLoop();
    } catch {
      toast('Camera unavailable — use manual entry', 'error');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  };

  const scanLoop = async () => {
    // Uses the native BarcodeDetector API when available (Chromium/Android)
    const Detector = (window as any).BarcodeDetector;
    if (!Detector || !videoRef.current) return;
    try {
      const detector = new Detector({ formats: ['ean_13', 'upc_a', 'ean_8'] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes?.length) {
            const raw = codes[0].rawValue;
            stopCamera();
            setManual(raw);
            lookup(raw);
            return;
          }
        } catch { /* keep scanning */ }
        requestAnimationFrame(tick);
      };
      tick();
    } catch { /* detector init failed */ }
  };

  const addToInventory = async () => {
    if (!result?.barcode) return;
    try {
      await api(`/barcode/${result.barcode}/correction`, {
        method: 'PUT',
        body: { ...form, upsertHouseholdItem: true },
      });
      toast('Added to inventory');
      setResult(null);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const saveCorrection = async () => {
    if (!result?.barcode || !form.name) return;
    try {
      await api(`/barcode/${result.barcode}/correction`, {
        method: 'PUT',
        body: { name: form.name, brand: form.brand || undefined, category: form.category || undefined, defaultUnit: form.defaultUnit },
      });
      toast('Barcode mapping saved');
      setCorrectOpen(false);
      lookup(result.barcode);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  return (
    <div className="grid" style={{ gap: 16, maxWidth: 720 }}>
      <Card title="Scan or enter a barcode">
        <div className="form-row">
          <label>Barcode (EAN-13 / UPC-A / EAN-8)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="e.g. 8901030895555" inputMode="numeric" />
            <button className="btn" style={{ whiteSpace: 'nowrap' }} disabled={busy} onClick={() => lookup(manual)}>Look up</button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {!cameraOn ? (
            <button className="btn secondary" onClick={startCamera}>📷 Start camera scan</button>
          ) : (
            <button className="btn danger" onClick={stopCamera}>Stop camera</button>
          )}
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            Camera scanning uses your device's BarcodeDetector (Chrome/Android).
          </span>
        </div>
        {cameraOn && (
          <div style={{ marginTop: 14 }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', borderRadius: 12, background: '#000' }} />
          </div>
        )}
      </Card>

      {result && (
        <Card title={`Result — ${result.barcode}`}>
          {result.found && result.name ? (
            <div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <Badge tone="green">Found</Badge>
                <Badge tone="gray">{result.format}</Badge>
                <Badge tone="blue">{result.provider}</Badge>
              </div>
              <h3 style={{ margin: '0 0 4px' }}>{result.name}</h3>
              <p style={{ color: 'var(--muted)', marginTop: 0 }}>
                {result.brand} {result.category ? `· ${result.category}` : ''} · unit: {result.defaultUnit}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn" onClick={addToInventory}>+ Add to inventory</button>
                <button className="btn secondary" onClick={() => setCorrectOpen(true)}>Correct mapping</button>
              </div>
            </div>
          ) : (
            <div>
              <EmptyState icon="❓" text="Product not found in external databases." />
              <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                You can register this barcode manually — it will be cached for your household.
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button className="btn" onClick={() => setCorrectOpen(true)}>Register product</button>
              </div>
            </div>
          )}
        </Card>
      )}

      <Modal open={correctOpen} onClose={() => setCorrectOpen(false)} title="Register / correct barcode">
        <Field label="Product name *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <div className="form-grid">
          <Field label="Brand"><input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} /></Field>
          <Field label="Category"><input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
          <Field label="Default unit">
            <select value={form.defaultUnit} onChange={(e) => setForm({ ...form, defaultUnit: e.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="&nbsp;"><label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={form.upsert} onChange={(e) => setForm({ ...form, upsert: e.target.checked })} />
            Also add to my inventory
          </label></Field>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn secondary" onClick={() => setCorrectOpen(false)}>Cancel</button>
          <button className="btn" disabled={!form.name} onClick={saveCorrection}>Save</button>
        </div>
      </Modal>
    </div>
  );
}

export default function Page() {
  return <AppShell><ScanPage /></AppShell>;
}
