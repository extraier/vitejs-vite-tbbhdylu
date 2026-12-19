import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Lock, Music, Trash2, X } from 'lucide-react';
import { useEventEntitlement } from '../hooks/useEventEntitlement';
import {
  MAX_STORY_PHOTOS,
  mediaErrorText,
  musicToBase64,
  photoToBase64,
  readContent,
  saveInvitationContent,
  uploadInvitationMedia,
} from '../lib/invitationMedia';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Couple edits the themed invitation's cover photo, story, photo album and
 * background music. Files upload as soon as they are picked; guests see
 * nothing until 儲存.
 */
export function InvitationContentEditor({ ownerUid, eventId, experience, onToast, onRequestUnlock }) {
  // Own photos and music need the custom invitation unlock for this
  // wedding (HK$49, Premium, or one approved IG/FB post). The story
  // text stays free. A failed entitlement read (e.g. a co-owner) is
  // left to the server, which refuses the upload if it is locked.
  const entitlement = useEventEntitlement(eventId);
  const [serverLocked, setServerLocked] = useState(false);
  const locked = serverLocked
    || (!entitlement.loading && !entitlement.error && !entitlement.features?.customInvitation);
  const saved = readContent(experience);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const savedKey = JSON.stringify(saved);
  const lastSaved = useRef(savedKey);

  useEffect(() => {
    // Follow the live document only while there are no unsaved edits.
    setDraft((cur) => (same(cur, JSON.parse(lastSaved.current)) ? JSON.parse(savedKey) : cur));
    lastSaved.current = savedKey;
  }, [savedKey]);

  const dirty = !same(draft, saved);
  const update = (fn) => setDraft((cur) => fn(structuredClone(cur)));

  async function upload(files, kind) {
    setError('');
    const list = [...files];
    const urls = [];
    try {
      for (let i = 0; i < list.length; i += 1) {
        setBusy(list.length > 1 ? `上載緊 ${i + 1}/${list.length}…` : '上載緊…');
        const base64 = kind === 'music' ? await musicToBase64(list[i]) : await photoToBase64(list[i]);
        urls.push(await uploadInvitationMedia({ ownerUid, eventId, base64 }));
      }
    } catch (err) {
      if (/custom invitation locked/.test(String(err?.message || ''))) setServerLocked(true);
      setError(mediaErrorText(err));
    } finally {
      setBusy('');
    }
    return urls;
  }

  async function pickCover(e) {
    const [url] = await upload(e.target.files || [], 'photo');
    e.target.value = '';
    if (url) update((d) => ({ ...d, coverUrl: url }));
  }

  async function pickPhotos(e) {
    const room = MAX_STORY_PHOTOS - draft.story.photos.length;
    const files = [...(e.target.files || [])].slice(0, room);
    e.target.value = '';
    const urls = await upload(files, 'photo');
    if (urls.length) update((d) => ({ ...d, story: { ...d.story, photos: [...d.story.photos, ...urls] } }));
  }

  async function pickMusic(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const [url] = await upload([file], 'music');
    if (url) update((d) => ({ ...d, music: { url, title: d.music?.title || file.name.replace(/\.[^.]+$/, '').slice(0, 60) } }));
  }

  async function save() {
    setBusy('儲存緊…');
    setError('');
    try {
      const content = await saveInvitationContent({ ownerUid, eventId, content: draft });
      setDraft(content);
      onToast?.('✅ 喜帖內容已更新，嘉賓重新打開連結就會見到');
    } catch {
      setError('儲存唔到，請檢查網絡再試。');
    } finally {
      setBusy('');
    }
  }

  const fileBtn = 'inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-rose-400';

  return (
    <div className="mt-4 space-y-5 rounded-xl border border-slate-200 bg-slate-50 p-4" data-testid="invitation-content-editor">
      {locked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3" data-testid="invitation-media-lock">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-900">
            <Lock className="h-4 w-4" aria-hidden="true" /> 上載自己嘅封面相、相簿同音樂要先解鎖
          </p>
          <p className="mt-1 text-xs text-amber-800">
            每場婚禮解鎖一次：IG/FB Story 標記 @savetheday.hk 免費解鎖，或者付費。喜帖款式同故事文字免費。
          </p>
          {onRequestUnlock && (
            <button
              type="button"
              onClick={onRequestUnlock}
              className="mt-2 min-h-[44px] rounded-full bg-rose-600 px-5 text-sm font-bold text-white hover:bg-rose-700"
            >
              解鎖呢場婚禮
            </button>
          )}
        </div>
      )}
      <div>
        <h4 className="text-sm font-bold text-slate-800">封面相</h4>
        <div className="mt-2 flex items-center gap-3">
          {draft.coverUrl ? (
            <img src={draft.coverUrl} alt="封面相" className="h-20 w-16 rounded-lg object-cover" />
          ) : (
            <span className="flex h-20 w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-500">未有</span>
          )}
          {!locked && <label className={fileBtn}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            {draft.coverUrl ? '換相' : '揀相'}
            <input type="file" accept="image/*" className="sr-only" onChange={pickCover} disabled={Boolean(busy)} />
          </label>}
          {draft.coverUrl && (
            <button type="button" onClick={() => update((d) => ({ ...d, coverUrl: null }))} className="text-sm font-bold text-rose-700 underline underline-offset-4">
              移除
            </button>
          )}
        </div>
      </div>

      <div>
        <h4 className="text-sm font-bold text-slate-800">我們的故事</h4>
        <label className="mt-2 block text-xs text-slate-600">
          標題
          <input
            value={draft.story.title}
            maxLength={40}
            placeholder="我們的故事"
            onChange={(e) => update((d) => ({ ...d, story: { ...d.story, title: e.target.value } }))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
        <label className="mt-2 block text-xs text-slate-600">
          內容（{draft.story.text.length}/1200）
          <textarea
            value={draft.story.text}
            maxLength={1200}
            rows={4}
            placeholder="點樣識、第一次約會、求婚…想同嘉賓分享嘅都可以寫"
            onChange={(e) => update((d) => ({ ...d, story: { ...d.story, text: e.target.value } }))}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          />
        </label>
      </div>

      <div>
        <h4 className="text-sm font-bold text-slate-800">相簿（{draft.story.photos.length}/{MAX_STORY_PHOTOS}）</h4>
        {draft.story.photos.length > 0 && (
          <ul className="mt-2 grid grid-cols-3 gap-2">
            {draft.story.photos.map((url, i) => (
              <li key={url} className="relative">
                <img src={url} alt={`相簿第 ${i + 1} 張`} className="aspect-square w-full rounded-lg object-cover" />
                <button
                  type="button"
                  aria-label={`移除相簿第 ${i + 1} 張`}
                  onClick={() => update((d) => ({ ...d, story: { ...d.story, photos: d.story.photos.filter((u) => u !== url) } }))}
                  className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!locked && draft.story.photos.length < MAX_STORY_PHOTOS && (
          <label className={`${fileBtn} mt-2`}>
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
            加相（可以揀幾張）
            <input type="file" accept="image/*" multiple className="sr-only" onChange={pickPhotos} disabled={Boolean(busy)} />
          </label>
        )}
      </div>

      <div>
        <h4 className="text-sm font-bold text-slate-800">背景音樂</h4>
        <p className="text-xs text-slate-600">嘉賓撳音樂掣先會播。MP3 或 M4A，細過 6 MB。請用你有權使用嘅音樂。</p>
        {draft.music ? (
          <div className="mt-2 space-y-2">
            <audio controls preload="none" src={draft.music.url} className="w-full" />
            <label className="block text-xs text-slate-600">
              歌名（嘉賓會見到）
              <input
                value={draft.music.title}
                maxLength={60}
                onChange={(e) => update((d) => ({ ...d, music: { ...d.music, title: e.target.value } }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              />
            </label>
            <button type="button" onClick={() => update((d) => ({ ...d, music: null }))} className="inline-flex items-center gap-1 text-sm font-bold text-rose-700 underline underline-offset-4">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> 移除音樂
            </button>
          </div>
        ) : locked ? null : (
          <label className={`${fileBtn} mt-2`}>
            <Music className="h-4 w-4" aria-hidden="true" />
            揀音樂檔
            <input type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a" className="sr-only" onChange={pickMusic} disabled={Boolean(busy)} />
          </label>
        )}
      </div>

      <p className="text-xs text-slate-600">相片同音樂會放喺喜帖度，有喜帖連結嘅人都睇到、聽到。</p>
      {error && <p role="alert" className="text-sm font-bold text-rose-700">{error}</p>}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || Boolean(busy)}
          className="min-h-[44px] rounded-full bg-slate-900 px-6 text-sm font-bold text-white disabled:opacity-50"
        >
          儲存喜帖內容
        </button>
        <span className="text-sm text-slate-600" aria-live="polite">{busy || (dirty ? '有未儲存嘅改動' : '')}</span>
      </div>
    </div>
  );
}
