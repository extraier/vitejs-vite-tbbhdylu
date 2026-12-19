/**
 * PurchaseModal — couple pays for an unlock via Stripe, PayMe, or FPS.
 *
 * For MVP we show the three options with brief instructions and a
 * "I paid" confirmation. The Stripe path needs Stripe Checkout
 * integration (TODO), PayMe/FPS paths use screenshot upload for
 * admin verification.
 *
 * 2026-07-21 — initial release.
 */

import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { storage, functions, db, appId } from '../lib/firebase';
import { X, CreditCard, Upload, Smartphone, Building2, Check, AlertCircle } from 'lucide-react';
import type { UnlockType } from '../screens/EventsDashboard';
import { isAndroidApp } from '../lib/nativeShell';

// 2026-08-07 — Platform payment settings live in Firestore at
// /artifacts/{appId}/platform/paymentSettings. Admin-only writes
// (see firestore.rules), public-for-signed-in reads. PurchaseModal
// reads on open and renders the QR + banking text. Fallback values
// below are only used when the admin hasn't configured yet (so
// the modal still renders something legible instead of an empty
// placeholder).
//
// Admin screen: src/screens/AdminPaymentSettings.jsx (reached via
// RoleSimulator 💳 收款設定 pill).
const PAYMENT_SETTINGS_DOC = `artifacts/${appId}/platform/paymentSettings`;

// Fallback when admin hasn't configured yet. Bank-of-last-resort
// so couples can still see SOMETHING — never quote live details
// from this default; once an admin fills in the real values,
// this constant is shadowed by Firestore data.
const PAYMENT_DEFAULTS = {
  paymeQrUrl: null, // No QR by default — couples will see a "尚未設定" placeholder
  // 2026-12-11 — no placeholder bank details. The old sample FPS ID
  // looked real, and a couple could have paid into it.
  fpsBankName: '',
  fpsAccountName: '',
  fpsId: '',
  fpsQrUrl: null,
};

const UNLOCK_LABELS: Record<UnlockType, string> = {
  'custom-template': '上傳自訂電子喜帖設計',
  // 2026-08-02 — storage is just storage now. Watermark
  // removal is its own unlock line below.
  'storage-500mb': '+500MB 相簿容量',
  'permanent-archive': '永久保存婚禮檔案',
  // 2026-08-02 — Watermark removal as its own payable unlock.
  // Couples can pay $29 directly without doing the referral
  // social proof (matches the storage-500mb $29 price point).
  'watermark-removed': '移除相簿浮水印',
};

const UNLOCK_PRICING: Record<UnlockType, number> = {
  'custom-template': 49,
  'storage-500mb': 29,
  'permanent-archive': 39,
  'watermark-removed': 29,
};

const BUNDLE_PRICE = 99;

type PaymentMethod = 'stripe' | 'payme' | 'fps' | null;
// 2026-07-30 — 'premium' is the recommended bundle choice. Replaces
// the old 'bundle' label so the UI frames it as a membership
// purchase, not a "buy everything at a discount" upsell.
type UnlockChoice = UnlockType | 'premium';

interface PurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  ownerUid: string;
  onSuccess: () => void;
  // 2026-08-19 — Manus P1.1: eventId is required on the receipt
  // (server validates it). We guard the submit button so a user
  // without a selected event sees a friendly message rather
  // than getting the server's "event not found" error.
  eventId: string | null;
  // 2026-07-30 — lockedTypes is optional. The hooks below read
  // `.length` on first render, so an undefined value crashes the
  // whole React tree even when `isOpen === false` (the conditional
  // `return null` happens AFTER the useState lines). Defaulting to
  // `[]` makes the modal safely no-op when no caller wires it up,
  // and the default `choice` falls through to 'premium' which is
  // what every existing call site wants anyway.
  lockedTypes?: UnlockType[];
  /** Offer the free route: an IG/FB post that unlocks this wedding. */
  onSocialProof?: () => void;
}

async function uploadPaymentReceiptHelper(
  ownerUid: string,
  file: File,
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  const path = `payment-receipts/${ownerUid}/${Date.now()}-${safeName}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, { contentType: file.type });
  return await getDownloadURL(storageRef);
}

export function PurchaseModal({ isOpen, onClose, ownerUid, onSuccess, lockedTypes = [], eventId, onSocialProof }: PurchaseModalProps) {
  const [choice, setChoice] = useState<UnlockChoice>(
    lockedTypes.length === 3 ? 'premium' : (lockedTypes[0] ?? 'premium'),
  );
  const [method, setMethod] = useState<PaymentMethod>(null);
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<null | { estimatedTime: string }>(null);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  // 2026-08-07 — Platform payment settings (PayMe QR + FPS banking).
  // Loaded on open from /artifacts/{appId}/platform/paymentSettings.
  // Falls back to PAYMENT_DEFAULTS if the doc doesn't exist or the
  // admin hasn't configured yet — better than an empty placeholder
  // for couples who land on the modal before the admin's first save.
  const [paymeQrUrl, setPaymeQrUrl] = useState<string | null>(PAYMENT_DEFAULTS.paymeQrUrl);
  const [fpsQrUrl, setFpsQrUrl] = useState<string | null>(PAYMENT_DEFAULTS.fpsQrUrl);
  const [fpsBankName, setFpsBankName] = useState(PAYMENT_DEFAULTS.fpsBankName);
  const [fpsAccountName, setFpsAccountName] = useState(PAYMENT_DEFAULTS.fpsAccountName);
  const [fpsId, setFpsId] = useState(PAYMENT_DEFAULTS.fpsId);
  // 2026-12-11 — PayMe / FPS stay closed until an admin sets
  // `paymentsOpen: true` in 收款設定. Closed by default, including
  // while the settings doc is loading or fails to load.
  const [paymentsOpen, setPaymentsOpen] = useState(false);

  // 2026-08-07 — Lazy-fetch the platform payment settings when the
  // modal opens. Cheap single doc read; if it fails (network,
  // permissions), we silently fall back to PAYMENT_DEFAULTS rather
  // than blocking the modal with a scary error — couples can still
  // submit a receipt, admin can re-verify banking text in the
  // AdminPaymentSettings screen anyway.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, PAYMENT_SETTINGS_DOC));
        if (cancelled || !snap.exists()) return;
        const d = snap.data();
        if (d.paymeQrUrl !== undefined) setPaymeQrUrl(d.paymeQrUrl || null);
        if (d.fpsQrUrl !== undefined) setFpsQrUrl(d.fpsQrUrl || null);
        if (typeof d.fpsBankName === 'string') setFpsBankName(d.fpsBankName);
        if (typeof d.fpsAccountName === 'string') setFpsAccountName(d.fpsAccountName);
        if (typeof d.fpsId === 'string') setFpsId(d.fpsId);
        setPaymentsOpen(d.paymentsOpen === true);
      } catch {
        // Silent — defaults stay in place. Couples don't need an
        // error toast for a config-loading failure.
      }
    })();
    return () => { cancelled = true; };
  }, [isOpen]);

  if (!isOpen) return null;

  const price = choice === 'premium' ? BUNDLE_PRICE : UNLOCK_PRICING[choice];

  const handleStripeCheckout = () => {
    alert('Stripe 付款準備中... 請用 PayMe 或 FPS 暫時付款。');
  };

  const handleScreenshotUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) {
      setError('截圖不能超過 5MB');
      return;
    }
    if (!f.type.startsWith('image/')) {
      setError('請上傳圖片檔案');
      return;
    }
    setError(null);
    setScreenshot(f);
  };

  const handleSubmitReceipt = async () => {
    if (!paymentsOpen || !method || method === 'stripe') return;
    if (!screenshot) {
      setError('請上傳付款截圖');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (!eventId) {
        // 2026-08-19 — Manus P1.1: server requires eventId.
        // The submit button is gated earlier (rendered disabled
        // when eventId is null) so reaching this branch means
        // the parent component bypassed that guard. Surface a
        // friendly HK-zh message instead of submitting an
        // invalid receipt.
        setError('請先選擇一個婚禮活動再付款。');
        setSubmitting(false);
        return;
      }
      const screenshotUrl = await uploadPaymentReceiptHelper(ownerUid, screenshot);
      const fn = httpsCallable(functions, 'submitPaymentReceipt');
      const result = await fn({
        unlockType: choice,
        amount: price,
        paymentMethod: method,
        screenshotUrl,
        reference: reference || undefined,
        eventId,
      });
      const data = result.data as any;
      setSuccess({ estimatedTime: data.estimatedReviewTime });
      setTimeout(() => onSuccess(), 1500);
    } catch (e: any) {
      setError(`提交失敗：${e?.message || '請稍後再試'}`);
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setMethod(null);
    setScreenshot(null);
    setSuccess(null);
    setError(null);
    setReference('');
  };

  if (isAndroidApp()) {
    return (
      <div className="fixed inset-0 bg-slate-900/70 z-[60] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-sm w-full p-6 text-center">
          {/* 2026-12-11 — Google Play: no pointer to an outside payment page. */}
          <p className="text-lg font-bold text-slate-800 mb-4">呢個功能喺 app 暫時未開通</p>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-bold">
            關閉
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && !submitting && onClose()}
    >
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl">
        <div className="sticky top-0 bg-gradient-to-r from-amber-50 to-rose-50 border-b border-rose-100 px-5 py-3 flex items-center justify-between rounded-t-2xl">
          <div className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-rose-600" />
            <h2 className="text-lg font-black text-slate-800">升級 Premium</h2>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="bg-white/80 hover:bg-white rounded-full p-1.5 disabled:opacity-30"
          >
            <X className="w-4 h-4 text-slate-700" />
          </button>
        </div>

        <div className="p-5">
          {success ? (
            <div className="text-center py-8">
              <div className="w-16 h-16 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                <Check className="w-8 h-8 text-emerald-600" />
              </div>
              <h3 className="text-lg font-black text-slate-800 mb-2">提交成功！</h3>
              <p className="text-sm text-slate-600">{success.estimatedTime}</p>
              <p className="text-xs text-slate-400 mt-2">
                管理員會透過電郵通知你確認結果
              </p>
            </div>
          ) : (
            <>
              <div className="mb-4">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  想解鎖邊個？
                </label>
                <div className="space-y-2">
                  {/*
                    2026-07-30 — Premium is the primary CTA and is
                    shown first regardless of which unlocks are
                    locked. This is the "升級 Premium" entry point.
                    Per-unlock options are secondary, shown below as
                    "要單獨解鎖?" alternatives.
                  */}
                  <button
                    type="button"
                    onClick={() => setChoice('premium')}
                    className={`w-full text-left px-3 py-2.5 rounded-lg border-2 transition-colors flex items-center justify-between ${
                      choice === 'premium' ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <span className="text-sm font-bold text-slate-800">👑 Premium 會員</span>
                      <span className="block text-xs text-emerald-600 font-bold">3 個功能 + 永久 Premium 徽章</span>
                    </div>
                    <span className="text-base font-black text-rose-600">${BUNDLE_PRICE}</span>
                  </button>
                  {lockedTypes.length > 0 && (
                    <>
                      <p className="text-[10px] text-slate-400 text-center mt-2 mb-1">— 或者單獨解鎖 —</p>
                      {lockedTypes.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setChoice(t)}
                          className={`w-full text-left px-3 py-2.5 rounded-lg border-2 transition-colors flex items-center justify-between ${
                            choice === t ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <span className="text-sm font-bold text-slate-800">{UNLOCK_LABELS[t]}</span>
                          <span className="text-base font-black text-rose-600">${UNLOCK_PRICING[t]}</span>
                        </button>
                      ))}
                    </>
                  )}
                  {onSocialProof && lockedTypes.includes('custom-template') && (
                    <button
                      type="button"
                      onClick={onSocialProof}
                      className="w-full mt-2 text-left px-3 py-2.5 rounded-lg border-2 border-dashed border-rose-300 bg-white hover:bg-rose-50 flex items-center justify-between"
                    >
                      <span className="text-sm font-bold text-slate-800">
                        📸 免費：IG/FB Story 標記 @savetheday.hk
                        <span className="block text-xs font-normal text-slate-500">核實後解鎖呢場婚禮</span>
                      </span>
                      <span className="text-base font-black text-emerald-600">$0</span>
                    </button>
                  )}
                </div>
              </div>

              {!paymentsOpen && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4 text-center">
                  <p className="text-sm font-bold text-amber-800">PayMe / FPS 付款暫時未開放</p>
                  <p className="text-xs text-amber-700 mt-1">開放後會喺呢度顯示付款方法，敬請期待。</p>
                </div>
              )}

              {paymentsOpen && (
              <>
              <div className="mb-4">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                  揀付款方法
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => { setMethod('stripe'); reset(); }}
                    className={`px-3 py-3 rounded-lg border-2 transition-colors flex flex-col items-center gap-1 ${
                      method === 'stripe' ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <CreditCard className="w-5 h-5 text-slate-700" />
                    <span className="text-xs font-bold">Stripe</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMethod('payme'); setScreenshot(null); }}
                    className={`px-3 py-3 rounded-lg border-2 transition-colors flex flex-col items-center gap-1 ${
                      method === 'payme' ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <Smartphone className="w-5 h-5 text-slate-700" />
                    <span className="text-xs font-bold">PayMe</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setMethod('fps'); setScreenshot(null); }}
                    className={`px-3 py-3 rounded-lg border-2 transition-colors flex flex-col items-center gap-1 ${
                      method === 'fps' ? 'border-rose-500 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <Building2 className="w-5 h-5 text-slate-700" />
                    <span className="text-xs font-bold">FPS</span>
                  </button>
                </div>
              </div>

              {method === 'stripe' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4">
                  <p className="text-sm text-slate-700 mb-3">
                    用信用卡 / Apple Pay / Google Pay 即時付款，付款成功自動解鎖。
                  </p>
                  <button
                    type="button"
                    onClick={handleStripeCheckout}
                    className="w-full bg-rose-600 text-white font-bold py-2.5 rounded-lg hover:bg-rose-700"
                  >
                    以 ${price} 付款
                  </button>
                </div>
              )}

              {method === 'payme' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4">
                  <p className="text-sm font-bold text-slate-700 mb-2">PayMe 付款步驟：</p>
                  <ol className="text-sm text-slate-600 space-y-1 list-decimal list-inside mb-3">
                    <li>用 PayMe App 掃以下 QR code 或搵「Save The Day」</li>
                    <li>過數 <strong>HK${price}</strong> 到我們嘅 PayMe</li>
                    <li>上傳付款截圖畀我哋確認</li>
                  </ol>
                  {/* 2026-08-07 — PayMe QR is now sourced from
                      /platform/paymentSettings.paymeQrUrl (admin uploads
                      it via AdminPaymentSettings). Falls back to a
                      placeholder when the admin hasn't configured yet
                      so the modal still renders. */}
                  <div className="bg-white rounded-lg p-3 mb-3 flex items-center justify-center">
                    <div className="text-center">
                      <div className="w-32 h-32 bg-slate-100 border-2 border-slate-300 rounded-lg flex items-center justify-center mx-auto mb-1 overflow-hidden">
                        {paymeQrUrl ? (
                          <img
                            src={paymeQrUrl}
                            alt="PayMe QR"
                            className="w-full h-full object-contain"
                            loading="lazy"
                          />
                        ) : (
                          <span className="text-xs text-slate-500 px-2 text-center">
                            PayMe QR 尚未設定<br/>(請聯絡管理員)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">HK${price} · Save The Day</p>
                    </div>
                  </div>
                  <ReceiptUpload
                    onFile={handleScreenshotUpload}
                    screenshot={screenshot}
                    reference={reference}
                    onReference={setReference}
                  />
                </div>
              )}

              {method === 'fps' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4">
                  <p className="text-sm font-bold text-slate-700 mb-2">FPS 銀行轉帳：</p>
                  {/* 2026-08-07 — FPS banking details sourced from
                      /platform/paymentSettings.{fpsBankName,fpsAccountName,fpsId}.
                      Falls back to PAYMENT_DEFAULTS so couples can
                      always see something legible. */}
                  <div className="bg-white rounded-lg p-3 mb-3 text-sm space-y-1">
                    <p><strong>銀行：</strong> {fpsBankName}</p>
                    <p><strong>戶口名稱：</strong> {fpsAccountName}</p>
                    <p><strong>FPS ID：</strong> {fpsId}</p>
                    <p><strong>金額：</strong> HK${price}</p>
                  </div>
                  {/* FPS QR (optional — admin may configure it but
                      doesn't have to). Renders inline if set. */}
                  {fpsQrUrl && (
                    <div className="bg-white rounded-lg p-3 mb-3 flex items-center justify-center">
                      <img
                        src={fpsQrUrl}
                        alt="FPS QR"
                        className="w-32 h-32 object-contain"
                        loading="lazy"
                      />
                    </div>
                  )}
                  <p className="text-xs text-slate-600 mb-3">
                    ⚠️ 過數完成後請上傳收據截圖
                  </p>
                  <ReceiptUpload
                    onFile={handleScreenshotUpload}
                    screenshot={screenshot}
                    reference={reference}
                    onReference={setReference}
                  />
                </div>
              )}

              </>
              )}

              {error && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 flex items-start gap-2 mb-3">
                  <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-rose-700">{error}</p>
                </div>
              )}

              {paymentsOpen && (method === 'payme' || method === 'fps') && (
                <button
                  type="button"
                  onClick={handleSubmitReceipt}
                  disabled={submitting || !screenshot || !eventId}
                  title={!eventId ? '請先選擇一個婚禮活動' : undefined}
                  className="w-full bg-rose-600 text-white font-bold py-2.5 rounded-lg hover:bg-rose-700 disabled:opacity-40 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      提交中...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      提交付款證明
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ReceiptUpload({
  onFile,
  screenshot,
  reference,
  onReference,
}: {
  onFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  screenshot: File | null;
  reference: string;
  onReference: (v: string) => void;
}) {
  return (
    <>
      <label className="block text-xs font-bold text-slate-700 mb-1 mt-3">
        付款截圖 *
      </label>
      <div className="relative">
        <input
          type="file"
          accept="image/*"
          onChange={onFile}
          className="block w-full text-sm text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-bold file:bg-rose-50 file:text-rose-700 hover:file:bg-rose-100"
        />
        {screenshot && (
          <p className="text-xs text-emerald-600 mt-1">
            ✓ 已選擇：{screenshot.name} ({(screenshot.size / 1024).toFixed(0)} KB)
          </p>
        )}
      </div>
      <label className="block text-xs font-bold text-slate-700 mb-1 mt-3">
        交易參考編號（選填）
      </label>
      <input
        type="text"
        value={reference}
        onChange={(e) => onReference(e.target.value.slice(0, 50))}
        placeholder="例：FPS20260721-001"
        maxLength={50}
        className="w-full px-3 py-2 rounded-lg border border-slate-300 outline-none focus:border-rose-400 text-sm"
      />
      <p className="text-[10px] text-slate-500 mt-1">
        提交後管理員會喺 24 小時內確認，確認後自動解鎖功能
      </p>
    </>
  );
}