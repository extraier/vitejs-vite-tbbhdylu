import {
  CO_OWNER_BLOCK_MESSAGE,
  DELETED_ITEMS,
  KEPT_ITEMS,
  SUPPORT_EMAIL,
  SUPPORT_REMOVAL_NOTE,
} from '../lib/accountDeletionCopy';

export function DeleteAccountPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 px-4 py-10">
      <main className="max-w-xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
        <p className="text-xs font-bold tracking-widest text-slate-400 uppercase">Save the Day</p>
        <h1 className="text-2xl font-black mt-1 mb-4">刪除帳戶</h1>
        <p className="text-sm leading-relaxed text-slate-700">
          登入 savetheday.io，打開個人檔案，撳「刪除帳戶」，然後輸入「刪除」。
          新人、兄弟姊妹同商戶都用呢個步驟。刪除之後唔可以復原。
        </p>
        <p className="text-sm leading-relaxed text-rose-800 mt-4" data-testid="co-owner-block-note">
          {CO_OWNER_BLOCK_MESSAGE}
        </p>
        <h2 className="text-sm font-black mt-6 mb-2">會刪除</h2>
        <ul className="text-sm text-slate-700 space-y-2 list-disc pl-5">
          {DELETED_ITEMS.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <h2 className="text-sm font-black mt-6 mb-2">會保留</h2>
        <ul className="text-sm text-slate-700 space-y-2 list-disc pl-5">
          {KEPT_ITEMS.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p className="text-sm leading-relaxed text-slate-700 mt-4">
          {SUPPORT_REMOVAL_NOTE.split(SUPPORT_EMAIL)[0]}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
          {SUPPORT_REMOVAL_NOTE.split(SUPPORT_EMAIL)[1]}
        </p>
        <a href="/" className="inline-block mt-6 text-sm font-bold text-rose-600">返回首頁</a>
      </main>
    </div>
  );
}
