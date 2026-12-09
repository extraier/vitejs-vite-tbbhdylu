import { LogOut } from 'lucide-react';

const COPY = {
  pending: {
    title: '審批中',
    body: '你嘅商戶申請正在審批。審批完成之後先可以進入商戶後台。',
  },
  suspended: {
    title: '帳戶已暫停',
    body: '呢個商戶帳戶已暫停，暫時唔可以進入商戶後台。',
  },
  deactivated: {
    title: '帳戶已暫停',
    body: '呢個商戶帳戶已暫停，暫時唔可以進入商戶後台。',
  },
};

export function VendorAccountHold({ status, onLogout }) {
  const copy = COPY[status] || COPY.suspended;
  return (
    <div className="max-w-lg mx-auto mt-16 px-4 text-center" data-testid="vendor-account-hold">
      <h1 className="text-2xl font-black text-slate-900">{copy.title}</h1>
      <p className="mt-3 text-sm text-slate-600 leading-relaxed">{copy.body}</p>
      {onLogout && (
        <button
          type="button"
          onClick={onLogout}
          className="mt-8 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700"
        >
          <LogOut className="w-4 h-4" />
          登出
        </button>
      )}
    </div>
  );
}
