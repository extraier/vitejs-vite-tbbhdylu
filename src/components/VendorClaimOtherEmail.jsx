import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';

/**
 * Vendor signed in as email X when the invite went to email Y.
 * The reply never says whether an invite for Y exists.
 */
export function VendorClaimOtherEmail() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function requestCode(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const call = httpsCallable(functions, 'requestVendorEmailClaim');
      const res = await call({ email: email.trim() });
      setSent(true);
      setMessage(res.data?.message || '如果呢個電郵有邀請，我哋已經寄出確認碼。');
    } catch (err) {
      setMessage(err?.message || '請稍後再試。');
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const call = httpsCallable(functions, 'confirmVendorEmailClaim');
      await call({ email: email.trim(), code: code.trim() });
      setMessage('已連結呢個電郵嘅邀請。');
    } catch (err) {
      setMessage(err?.message || '確認碼唔正確或已過期。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={sent ? confirmCode : requestCode}
      className="bg-white border border-slate-200 rounded-2xl p-4 mb-6"
    >
      <h3 className="font-bold text-slate-800 mb-1">邀請發咗去另一個 email？</h3>
      <p className="text-sm text-slate-500 mb-3">
        輸入邀請信嘅電郵。我哋會寄一個確認碼去嗰度。未確認之前唔會連結任何邀請。
      </p>
      <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="vendor-claim-email">
        邀請電郵
      </label>
      <input
        id="vendor-claim-email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="w-full border border-slate-200 rounded-lg px-3 py-2 mb-3"
        required
      />
      {sent && (
        <>
          <label className="block text-sm font-medium text-slate-700 mb-1" htmlFor="vendor-claim-code">
            確認碼
          </label>
          <input
            id="vendor-claim-code"
            inputMode="numeric"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 mb-3"
            required
          />
        </>
      )}
      <button
        type="submit"
        disabled={busy}
        className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-bold disabled:opacity-60"
      >
        {sent ? '確認' : '寄確認碼'}
      </button>
      {message && <p className="text-sm text-slate-600 mt-3">{message}</p>}
    </form>
  );
}
