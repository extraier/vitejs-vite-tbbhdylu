import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { Check } from 'lucide-react';
import { functions } from '../lib/firebase';
import { useGuestExperience } from '../hooks/useGuestExperience';
import { INVITATION_THEMES } from '../lib/invitationThemes';
import { InvitationContentEditor } from './InvitationContentEditor';

const OPTIONS = [
  { id: 'plain', label: '原本版面', description: '一頁過，同而家一樣', swatch: ['#0f172a', '#ffffff'] },
  ...Object.values(INVITATION_THEMES).map((t) => ({
    id: t.id,
    label: t.label,
    description: `${t.description}；封面加分頁`,
    swatch: [t.cover.bg, t.cover.accent],
  })),
];

/** Couple setting: which look guests see when they open their link. */
export function InvitationThemePicker({ currentUser, eventId, onToast, onRequestUnlock }) {
  const ownerUid = currentUser?.uid;
  const { data, loading, error } = useGuestExperience({ enabled: Boolean(ownerUid && eventId), ownerUid, eventId });
  const stored = data?.theme?.templateId || 'plain';
  const [choice, setChoice] = useState(stored);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setChoice(INVITATION_THEMES[stored] ? stored : 'plain'); }, [stored]);

  async function pick(id) {
    if (busy || id === choice) return;
    const before = choice;
    setChoice(id);
    setBusy(true);
    try {
      await httpsCallable(functions, 'saveInvitationTheme')({ ownerUid, eventId, templateId: id });
      onToast?.('✅ 喜帖款式已更新，嘉賓重新打開連結就會見到');
    } catch {
      setChoice(before);
      onToast?.('❌ 喜帖款式未能儲存，請稍後再試');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6" aria-labelledby="invitation-theme-title">
      <h3 id="invitation-theme-title" className="text-sm font-bold text-slate-700 mb-1">電子喜帖款式</h3>
      <p className="text-xs text-slate-600 mb-3">揀咗即時生效。可以喺嘉賓名單撳「預覽」睇嘉賓見到嘅樣。</p>
      {error && <p role="alert" className="text-sm text-rose-700 mb-2">讀取唔到而家嘅款式，請重新整理頁面。</p>}
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="電子喜帖款式">
        {OPTIONS.map((o) => {
          const on = choice === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy || loading || Boolean(error)}
              onClick={() => pick(o.id)}
              className={`relative rounded-xl border-2 p-3 text-left disabled:opacity-60 ${on ? 'border-rose-500 bg-rose-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
            >
              <span className="flex gap-1 mb-2" aria-hidden="true">
                {o.swatch.map((c) => (
                  <span key={c} className="h-5 w-5 rounded-full border border-black/10" style={{ background: c }} />
                ))}
              </span>
              <span className="block text-sm font-bold text-slate-800">{o.label}</span>
              <span className="block text-xs text-slate-600">{o.description}</span>
              {on && <Check className="absolute right-2 top-2 h-4 w-4 text-rose-600" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {choice !== 'plain' && !loading && !error && (
        <InvitationContentEditor ownerUid={ownerUid} eventId={eventId} experience={data} onToast={onToast} onRequestUnlock={onRequestUnlock} />
      )}
    </section>
  );
}
