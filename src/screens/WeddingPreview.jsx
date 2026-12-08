import { useState } from 'react';
import { ReceptionScanner } from './ReceptionScanner';
import { maskGuestName } from '../lib/receptionCheckIn';

const SCANNED_AT = Date.parse('2026-12-09T11:02:00Z');

const GUESTS = [
  {
    id: 'gst-preview',
    guestId: 'G0001',
    name: '陳大文',
    table: 'T12',
    tableNumber: 'T12',
    hasAttended: true,
    lastScannedByName: '接待阿明',
    lastScannedAt: SCANNED_AT,
  },
];

/**
 * Dev-only frames for the wedding-day screenshots. Production builds
 * never import this module. It mounts the real scanner and a find-seat
 * result list so the pictures match the shipped UI.
 */
export function WeddingPreview() {
  const frame = new URLSearchParams(window.location.search).get('frame') || 'already';
  const [undoNote, setUndoNote] = useState('');
  if (frame === 'find-seat') {
    const names = ['陳小明', '陳大明'];
    const shown = names.map((name) => maskGuestName(name));
    return (
      <div style={{ maxWidth: 420, margin: '24px auto', fontFamily: 'sans-serif' }}>
        <h1 style={{ fontSize: 20 }}>🪑 Reception 座位表</h1>
        <p style={{ color: '#64748B' }}>🔍 用你嘅名搵枱</p>
        <div style={{ border: '1px solid #E2E8F0', borderRadius: 8 }}>
          {shown.map((name, index) => (
            <div key={`${name}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', padding: 12 }}>
              <strong>{name}</strong>
              <span>→ T07</span>
            </div>
          ))}
        </div>
        <p data-testid="seat-updated">座位更新：19:02</p>
      </div>
    );
  }
  return (
    <div className="px-3 pt-3">
      {undoNote && (
        <p data-testid="undo-note" className="mb-3 rounded-xl bg-amber-100 px-4 py-3 text-lg font-black text-amber-900">
          {undoNote}
        </p>
      )}
      <ReceptionScanner
        ownerUid="preview-owner"
        eventId="preview-event"
        eventGuests={GUESTS}
        recentScans={[{
          id: 'gst-preview',
          guestDocId: 'gst-preview',
          guestName: '陳大文',
          table: 'T12',
          scannedAt: SCANNED_AT,
        }]}
        onCheckIn={async () => ({
          ok: true,
          already: true,
          message: '已報到 ✓ 由 接待阿明 於 19:02 簽到',
          helperName: '接待阿明',
          scannedAt: SCANNED_AT,
        })}
        onManualCheckIn={async () => ({
          ok: true,
          already: true,
          message: '已報到 ✓ 由 接待阿明 於 19:02 簽到',
        })}
        onUndoCheckIn={async () => {
          setUndoNote('已撤銷簽到');
        }}
        onAddWalkIn={async () => ({ ok: true, name: '即場賓客' })}
      />
    </div>
  );
}
