import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';

/**
 * Couple setting. Off by default. Turning it on rewrites this
 * event's reception directory so helpers can remind the restaurant.
 */
export function ReceptionAllergySetting({ currentUser, currentEvent, onToast }) {
  const enabled = currentEvent?.receptionCanSeeAllergies === true;
  const [busy, setBusy] = useState(false);
  const ownerUid = currentEvent?.ownerUid || currentUser?.uid;
  const eventId = currentEvent?.id;

  async function onChange(next) {
    if (!ownerUid || !eventId || busy) return;
    setBusy(true);
    try {
      const call = httpsCallable(functions, 'setReceptionAllergyVisibility');
      await call({ ownerUid, eventId, enabled: next });
      onToast?.(next ? '接待處可以睇到過敏資料' : '接待處唔會再睇到過敏資料');
    } catch (err) {
      onToast?.(err?.message || '設定未能儲存');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-slate-200 p-4">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1"
          checked={enabled}
          disabled={busy || !eventId}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>
          <span className="block font-bold text-slate-800">接待處可以睇到賓客過敏資料</span>
          <span className="block text-sm text-slate-500 mt-1">
            預設關閉。打開之後，接待處可以提醒餐廳邊位賓客有過敏。電話、電郵同備註仍然只係你哋睇到。
          </span>
        </span>
      </label>
    </section>
  );
}
