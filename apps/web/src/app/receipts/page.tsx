'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '@/components/AppShell';
import { Card, Badge, EmptyState, Loading, Modal, Field, fmtQty, fmtDate } from '@/components/ui';
import { api, API_BASE } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useToast } from '@/lib/toast';
import { Receipt, ReceiptLine, InventoryItem, Paginated } from '@/lib/types';

const statusTone = (s?: string) =>
  s === 'CONFIRMED' ? 'green' : s === 'CANCELLED' ? 'gray' : 'amber';
const ocrTone = (s?: string) =>
  s === 'PROCESSED' || s === 'MANUAL' ? 'green' : s === 'FAILED' ? 'red' : 'blue';

function ReceiptsPage() {
  const { householdId } = useAuth();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [detail, setDetail] = useState<Receipt | null>(null);
  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!householdId) return;
    setLoading(true);
    try {
      const res = await api<Paginated<Receipt> | Receipt[]>('/import/receipts', { query: { limit: 50 } });
      setReceipts(Array.isArray(res) ? res : res.items ?? []);
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [householdId, toast]);

  useEffect(() => { load(); }, [load]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res: any = await api('/import/receipts', { method: 'POST', formData: fd });
      toast(`Receipt uploaded — OCR status: ${res?.ocrStatus ?? 'PENDING'}`);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const openDetail = async (r: Receipt) => {
    try {
      const full: any = await api(`/import/receipts/${r.id}`);
      setDetail(full);
      setLines(full.lines ?? []);
      const it = await api<Paginated<InventoryItem>>('/inventory/items', { query: { limit: 100 } });
      setItems(it.items ?? []);
    } catch (e: any) { toast(e.message, 'error'); }
  };

  const saveLines = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await api(`/import/receipts/${detail.id}/lines`, {
        method: 'PUT',
        body: {
          lines: lines.map((l) => ({
            productName: l.productName,
            quantity: Number(l.quantity) || 1,
            unit: l.unit ?? 'PIECE',
            unitPrice: l.unitPrice != null ? Number(l.unitPrice) : null,
            totalPrice: l.totalPrice != null ? Number(l.totalPrice) : null,
            matchedItemId: l.matchedItemId || null,
            expiryAt: l.expiryAt || null,
            included: l.included !== false,
            rawText: l.rawText || undefined,
          })),
        },
      });
      toast('Lines saved');
      openDetail(detail);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const confirm = async (createMissing: boolean) => {
    if (!detail) return;
    setBusy(true);
    try {
      await api(`/import/receipts/${detail.id}/confirm`, {
        method: 'POST', body: { createMissingItems: createMissing },
      });
      toast('Receipt confirmed — items added to inventory & price history');
      setDetail(null);
      load();
    } catch (e: any) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const setLine = (idx: number, patch: Partial<ReceiptLine>) => {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <strong>Upload a receipt</strong>
            <div style={{ color: 'var(--muted)', fontSize: 13 }}>
              JPG/PNG/PDF/text — OCR extracts line items via the FastAPI ingest service, then you review & confirm into inventory.
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf,.txt"
            style={{ display: 'none' }}
            onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          />
          <button className="btn" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? 'Uploading…' : '📤 Upload receipt'}
          </button>
        </div>
      </Card>

      <Card title="Receipt imports">
        {loading ? <Loading /> : receipts.length === 0 ? (
          <EmptyState icon="🧾" text="No receipts imported yet." />
        ) : (
          <table>
            <thead><tr><th>Store</th><th>Date</th><th>Total</th><th>OCR</th><th>Status</th><th>Lines</th></tr></thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => openDetail(r)}>
                  <td><strong>{r.storeNameRaw ?? r.store?.name ?? 'Unknown store'}</strong>
                    {r.fileName && <div style={{ color: 'var(--muted)', fontSize: 11 }}>{r.fileName}</div>}
                  </td>
                  <td>{fmtDate(r.receiptDate)}</td>
                  <td>{r.totalAmount != null ? `${r.currency ?? '₹'}${fmtQty(Number(r.totalAmount))}` : '—'}</td>
                  <td><Badge tone={ocrTone(r.ocrStatus)}>{r.ocrStatus ?? 'PENDING'}</Badge></td>
                  <td><Badge tone={statusTone(r.confirmationStatus)}>{r.confirmationStatus ?? 'DRAFT'}</Badge></td>
                  <td>{r.lines?.length ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `Receipt — ${detail.storeNameRaw ?? detail.store?.name ?? 'Unknown'}` : ''} wide>
        {detail && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <Badge tone={statusTone(detail.confirmationStatus)}>{detail.confirmationStatus}</Badge>
              <Badge tone={ocrTone(detail.ocrStatus)}>OCR: {detail.ocrStatus}</Badge>
              {detail.totalAmount != null && <Badge tone="gray">Total {detail.currency ?? '₹'}{fmtQty(Number(detail.totalAmount))}</Badge>}
            </div>
            {detail.confirmationStatus === 'DRAFT' ? (
              <>
                <div style={{ maxHeight: 320, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10, marginBottom: 12 }}>
                  <table>
                    <thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Match to item</th><th>Exp.</th><th>In</th></tr></thead>
                    <tbody>
                      {lines.map((l, i) => (
                        <tr key={l.id ?? i}>
                          <td style={{ minWidth: 140 }}>
                            <input value={l.productName} onChange={(e) => setLine(i, { productName: e.target.value })} style={{ fontSize: 13, padding: '6px 8px' }} />
                          </td>
                          <td style={{ width: 70 }}><input type="number" step="0.001" min={0} value={Number(l.quantity ?? 1)} onChange={(e) => setLine(i, { quantity: Number(e.target.value) })} style={{ fontSize: 13, padding: '6px 8px' }} /></td>
                          <td style={{ width: 90 }}><input type="number" step="0.01" min={0} value={l.unitPrice != null ? Number(l.unitPrice) : ''} onChange={(e) => setLine(i, { unitPrice: e.target.value === '' ? null : Number(e.target.value) })} style={{ fontSize: 13, padding: '6px 8px' }} /></td>
                          <td style={{ width: 90 }}><input type="number" step="0.01" min={0} value={l.totalPrice != null ? Number(l.totalPrice) : ''} onChange={(e) => setLine(i, { totalPrice: e.target.value === '' ? null : Number(e.target.value) })} style={{ fontSize: 13, padding: '6px 8px' }} /></td>
                          <td style={{ minWidth: 160 }}>
                            <select value={l.matchedItemId ?? ''} onChange={(e) => setLine(i, { matchedItemId: e.target.value || null })} style={{ fontSize: 13, padding: '6px 8px' }}>
                              <option value="">— unmatched —</option>
                              {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                            </select>
                          </td>
                          <td style={{ width: 130 }}><input type="date" value={l.expiryAt ? String(l.expiryAt).slice(0, 10) : ''} onChange={(e) => setLine(i, { expiryAt: e.target.value || null })} style={{ fontSize: 13, padding: '6px 8px' }} /></td>
                          <td><input type="checkbox" style={{ width: 'auto' }} checked={l.included !== false} onChange={(e) => setLine(i, { included: e.target.checked })} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {detail.rawText && (
                  <details style={{ marginBottom: 12 }}>
                    <summary style={{ cursor: 'pointer', color: 'var(--muted)', fontSize: 13 }}>Raw OCR text</summary>
                    <pre style={{ background: 'var(--bg)', padding: 10, borderRadius: 8, fontSize: 12, whiteSpace: 'pre-wrap' }}>{detail.rawText}</pre>
                  </details>
                )}
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <button className="btn secondary" disabled={busy} onClick={saveLines}>Save line edits</button>
                  <button className="btn secondary" disabled={busy} onClick={() => confirm(false)}>Confirm (matched only)</button>
                  <button className="btn" disabled={busy} onClick={() => confirm(true)}>Confirm + create missing items</button>
                </div>
              </>
            ) : (
              <table>
                <thead><tr><th>Product</th><th>Qty</th><th>Price</th><th>Matched item</th></tr></thead>
                <tbody>
                  {(detail.lines ?? []).map((l) => (
                    <tr key={l.id}>
                      <td>{l.productName}</td>
                      <td>{fmtQty(Number(l.quantity ?? 1))} {l.unit}</td>
                      <td>{l.totalPrice != null ? `₹${fmtQty(Number(l.totalPrice))}` : '—'}</td>
                      <td>{l.matchedItem?.name ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function Page() {
  return <AppShell><ReceiptsPage /></AppShell>;
}
