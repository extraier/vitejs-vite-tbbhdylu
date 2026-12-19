// In-app cake-card (餅卡) plan: one budget line per wedding plus how many
// cards each guest household gets. Maths is shared with the public
// /cake-cards page. Money is integer cents (HKD).
import { bestQuote, hkToday, parseHkd } from '../../public/cake-cards/calc.js';

export { formatHkd, parseHkd } from '../../public/cake-cards/calc.js';

/** Fixed task id, so saving again updates the same budget line. */
export const CAKE_CARD_TASK_ID = 'cake-cards';
export const MAX_QTY_PER_GUEST = 20;
export const EXPIRY_WARN_DAYS = 30;

export const qtyOf = (guest) => {
  const n = Number(guest?.cakeCardQty);
  return Number.isInteger(n) && n > 0 ? Math.min(n, MAX_QTY_PER_GUEST) : 0;
};

/** Households ticked and cards allocated across the guest list. */
export function allocation(guests = []) {
  let households = 0;
  let cards = 0;
  for (const g of guests) {
    const q = qtyOf(g);
    if (q > 0) { households += 1; cards += q; }
  }
  return { households, cards };
}

/** Cards to buy: what is allocated, or one per household before anything is. */
export function suggestedNeed(guests = []) {
  const { cards } = allocation(guests);
  return cards > 0 ? cards : guests.length;
}

const count = (text) => {
  const t = String(text ?? '').trim();
  if (t === '') return 0;
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
};

/**
 * Check the form and work out the purchase. Returns { plan } or { error }
 * with a Chinese message for the field that is wrong.
 */
export function planFromForm(form) {
  const brand = String(form.brand ?? '').trim().slice(0, 40);
  const face = parseHkd(form.face);
  const price = parseHkd(form.price);
  const buy = count(form.buy);
  const free = count(form.free);
  const need = count(form.need);
  const expiry = String(form.expiry ?? '');
  if (!face) return { error: '請輸入每張面值，例如 120' };
  if (!price) return { error: '請輸入每張實際售價，例如 98' };
  if (buy === null || free === null || (free > 0 && !(buy > 0))) return { error: '買送優惠要係整數，例如買 10 送 1' };
  if (!need) return { error: '請輸入要買幾多張（1 至 9999）' };
  if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) return { error: '到期日格式唔啱' };
  const offer = { brand: brand || '餅卡', faceValueCents: face, priceCents: price, buy, free };
  const q = bestQuote(offer, need);
  return {
    plan: {
      brand: offer.brand,
      faceValueCents: face,
      priceCents: price,
      buy,
      free,
      need,
      paid: q.paid,
      freeCards: q.free,
      vouchers: q.vouchers,
      payableCents: q.payableCents,
      averageCents: q.averageCents,
      expiryDate: expiry || null,
    },
  };
}

/** Form fields from a saved plan (cents back to dollars text). */
export function formFromPlan(plan, fallbackNeed) {
  const dollars = (c) => (Number.isInteger(c) && c > 0 ? (c % 100 ? (c / 100).toFixed(2) : String(c / 100)) : '');
  return {
    brand: plan?.brand || '',
    face: dollars(plan?.faceValueCents),
    price: dollars(plan?.priceCents),
    buy: plan?.buy ? String(plan.buy) : '',
    free: plan?.free ? String(plan.free) : '',
    need: String(plan?.need || fallbackNeed || ''),
    expiry: plan?.expiryDate || '',
  };
}

/** Task fields for the budget line. Costs on tasks are in dollars. */
export function taskFieldsFor(plan, { eventId, eventName, eventDate }) {
  const dollars = plan.payableCents / 100;
  return {
    eventId,
    title: `餅卡（${plan.brand} ${plan.vouchers} 張）`,
    category: 'other',
    taskType: 'vendor',
    dueDate: plan.expiryDate || eventDate || hkToday(),
    dueTime: '',
    estimatedCost: dollars,
    actualCost: dollars,
    cakeCardPlan: plan,
    eventName: eventName || null,
    eventDate: eventDate || null,
  };
}

/** 'none' | 'ok' | 'soon' | 'expired', with whole days left (Hong Kong). */
export function expiryState(expiryDate, today = hkToday()) {
  if (!expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) return { state: 'none', days: null };
  const days = Math.round((Date.parse(`${expiryDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return { state: 'expired', days };
  return { state: days <= EXPIRY_WARN_DAYS ? 'soon' : 'ok', days };
}
