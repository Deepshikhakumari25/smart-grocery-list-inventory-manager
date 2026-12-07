'use client';

import Link from 'next/link';

export default function OfflinePage() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        background: '#f6f7f9',
        padding: 24,
      }}
    >
      <div style={{ textAlign: 'center', maxWidth: 420 }}>
        <div style={{ fontSize: 56, marginBottom: 12 }}>📡</div>
        <h1 style={{ fontSize: 22 }}>You're offline</h1>
        <p style={{ color: '#64748b' }}>
          Smart Grocery needs a connection for live data. Cached pages remain
          available — try reopening a page you visited recently.
        </p>
        <Link href="/" className="btn" style={{ marginTop: 16, display: 'inline-flex' }}>
          Try again
        </Link>
      </div>
    </div>
  );
}
