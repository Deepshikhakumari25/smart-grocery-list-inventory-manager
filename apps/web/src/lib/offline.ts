'use client';

// Offline mutation outbox backed by IndexedDB.
//
// Only idempotent-safe operations should be enqueued:
//  - grocery quick-add (server merges duplicates)
//  - entry check/uncheck (sets absolute `checked` state, not a toggle)
//  - entry delete (DELETE is naturally idempotent)
//
// Each queued mutation carries a unique idempotencyKey and is replayed in
// creation order when connectivity returns. Status is exposed to the UI so
// users can distinguish "saved locally" from "synced" — nothing is silently
// dropped, and failed items remain queued with their error for inspection.

import { api, getAccessToken, getHouseholdId } from './api';

const DB_NAME = 'sg-offline';
const DB_VERSION = 1;
const STORE = 'outbox';

export interface OutboxItem {
  id: string;               // auto-increment key (string form)
  idempotencyKey: string;   // stable client-generated key
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;             // API path relative to /api/v1, e.g. /grocery-lists/..\/quick-add
  body?: unknown;
  createdAt: string;
  attempts: number;
  status: 'pending' | 'failed';
  lastError?: string;
}

export type OutboxStatus = { online: boolean; pending: number; failed: number };

const listeners = new Set<(s: OutboxStatus) => void>();
let dbPromise: Promise<IDBDatabase> | null = null;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let syncing = false;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function allItems(): Promise<OutboxItem[]> {
  return tx<OutboxItem[]>('readonly', (s) => s.getAll() as IDBRequest<OutboxItem[]>);
}

async function notifyStatus() {
  const items = await allItems().catch(() => [] as OutboxItem[]);
  const s: OutboxStatus = {
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pending: items.filter((i) => i.status === 'pending').length,
    failed: items.filter((i) => i.status === 'failed').length,
  };
  listeners.forEach((l) => l(s));
}

export function subscribeOutbox(listener: (s: OutboxStatus) => void): () => void {
  listeners.add(listener);
  listener({
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pending: 0,
    failed: 0,
  });
  void notifyStatus();
  return () => listeners.delete(listener);
}

export async function outboxCount(): Promise<number> {
  const items = await allItems();
  return items.length;
}

/** Queue a mutation for later sync. Returns the queued item. */
export async function enqueueMutation(input: {
  method: OutboxItem['method'];
  path: string;
  body?: unknown;
}): Promise<OutboxItem> {
  const item: OutboxItem = {
    id: '',
    idempotencyKey: crypto.randomUUID(),
    method: input.method,
    path: input.path,
    body: input.body,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pending',
  };
  const id = await tx<IDBValidKey>('readwrite', (s) => s.add(item) as IDBRequest<IDBValidKey>);
  item.id = String(id);
  void notifyStatus();
  // Try to flush immediately — cheap no-op when already online & caught up.
  void syncOutbox();
  return item;
}

/** Replay queued mutations in order. Safe to call concurrently (guarded). */
export async function syncOutbox(): Promise<{ synced: number; failed: number }> {
  if (syncing || typeof navigator === 'undefined' || !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  if (!getAccessToken()) return { synced: 0, failed: 0 };
  syncing = true;
  let synced = 0;
  let failed = 0;
  try {
    const items = (await allItems())
      .filter((i) => i.status === 'pending')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    for (const item of items) {
      try {
        await api(item.path, { method: item.method, body: item.body });
        await tx('readwrite', (s) => s.delete(item.id));
        synced += 1;
      } catch (err) {
        failed += 1;
        const attempts = item.attempts + 1;
        const status: OutboxItem['status'] = attempts >= 8 ? 'failed' : 'pending';
        await tx('readwrite', (s) =>
          s.put({ ...item, attempts, status, lastError: err instanceof Error ? err.message : String(err) }),
        );
        // Stop on first failure to preserve ordering for dependent mutations.
        break;
      }
    }
  } finally {
    syncing = false;
    void notifyStatus();
  }
  return { synced, failed };
}

/** Remove a permanently failed item (user-initiated discard). */
export async function discardOutboxItem(id: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(id));
  void notifyStatus();
}

let booted = false;

/** Wire global listeners: sync on 'online' + periodic retry. Call once. */
export function initOfflineSync(): void {
  if (booted || typeof window === 'undefined') return;
  booted = true;

  window.addEventListener('online', () => void syncOutbox());
  window.addEventListener('offline', () => void notifyStatus());

  syncTimer = setInterval(() => void syncOutbox(), 30_000);
  syncTimer.unref?.();

  void notifyStatus();
}
