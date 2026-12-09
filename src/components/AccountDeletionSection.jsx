import { useState } from 'react';
import {
  CO_OWNER_BLOCK_MESSAGE,
  DELETE_CONFIRM_TEXT,
  DELETED_ITEMS,
  KEPT_ITEMS,
  SUPPORT_EMAIL,
  SUPPORT_REMOVAL_NOTE,
} from '../lib/accountDeletionCopy';
import { requestAccountDeletion } from '../lib/deleteAccount';

export function AccountDeletionSection({ onDeleted, requestDeletion = requestAccountDeletion }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (confirm !== DELETE_CONFIRM_TEXT || busy) return;
    setBusy(true);
    setError('');
    try {
      await requestDeletion(confirm);
      onDeleted?.();
    } catch (err) {
      setError(err?.message || '刪除帳戶失敗，請稍後再試。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4" data-testid="delete-account-section">
      <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 px-1">
        刪除帳戶
      </h2>
      <form onSubmit={submit} className="bg-white border border-rose-200 rounded-2xl shadow-sm p-4">
        <p className="text-sm text-slate-700 leading-relaxed">
          刪除之後唔可以復原。新人、兄弟姊妹同商戶都用同一個按鈕。
        </p>
        <p className="text-sm text-rose-800 leading-relaxed mt-3" data-testid="co-owner-block-note">
          {CO_OWNER_BLOCK_MESSAGE}
        </p>
        <div className="text-xs text-slate-600 mt-3 space-y-1">
          {DELETED_ITEMS.map((item) => <p key={item}>{item}</p>)}
        </div>
        <p className="text-xs font-bold text-slate-700 mt-3">會保留</p>
        <div className="text-xs text-slate-600 mt-1 space-y-1">
          {KEPT_ITEMS.map((item) => <p key={item}>{item}</p>)}
        </div>
        <p className="text-xs text-slate-700 mt-2 leading-relaxed">
          {SUPPORT_REMOVAL_NOTE.split(SUPPORT_EMAIL)[0]}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          {SUPPORT_REMOVAL_NOTE.split(SUPPORT_EMAIL)[1]}
        </p>
        <a href="/delete-account" className="inline-block text-xs font-bold text-rose-700 mt-3">
          公開說明：savetheday.io/delete-account
        </a>
        <label className="block text-xs font-bold text-slate-600 mt-4" htmlFor="delete-account-confirm">
          輸入「{DELETE_CONFIRM_TEXT}」確認
        </label>
        <input
          id="delete-account-confirm"
          data-testid="delete-account-confirm"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          className="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2 text-sm"
          autoComplete="off"
        />
        {error && <p className="text-xs text-rose-700 mt-2" role="alert">{error}</p>}
        <button
          type="submit"
          data-testid="delete-account-submit"
          disabled={confirm !== DELETE_CONFIRM_TEXT || busy}
          className="mt-3 w-full bg-rose-700 text-white font-bold py-3 rounded-xl disabled:opacity-40"
        >
          {busy ? '刪除中…' : '刪除帳戶'}
        </button>
      </form>
    </section>
  );
}
