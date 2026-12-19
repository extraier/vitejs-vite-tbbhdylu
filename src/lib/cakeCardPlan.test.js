import { describe, expect, it } from 'vitest';
import { allocation, expiryState, formFromPlan, planFromForm, qtyOf, suggestedNeed, taskFieldsFor } from './cakeCardPlan';

const guests = [{ id: 'a', cakeCardQty: 2 }, { id: 'b', cakeCardQty: 0 }, { id: 'c', cakeCardQty: 1 }, { id: 'd' }];

describe('allocation and suggestion', () => {
  it('counts ticked households and cards', () => {
    expect(allocation(guests)).toEqual({ households: 2, cards: 3 });
    expect(suggestedNeed(guests)).toBe(3);
    expect(suggestedNeed([{ id: 'a' }, { id: 'b' }])).toBe(2);
    expect(qtyOf({ cakeCardQty: 99 })).toBe(20);
    expect(qtyOf({ cakeCardQty: 1.5 })).toBe(0);
  });
});

describe('planFromForm (hand-checked)', () => {
  it('buys 21 for 23 cards with buy 10 get 1 at $90', () => {
    const { plan } = planFromForm({ brand: '示範', face: '100', price: '90', buy: '10', free: '1', need: '23', expiry: '2027-06-30' });
    expect(plan).toMatchObject({ paid: 21, freeCards: 2, vouchers: 23, payableCents: 189000, averageCents: 8217, expiryDate: '2027-06-30' });
  });

  it('names the wrong field', () => {
    expect(planFromForm({ face: '', price: '90', need: '5' }).error).toMatch('面值');
    expect(planFromForm({ face: '100', price: 'x', need: '5' }).error).toMatch('售價');
    expect(planFromForm({ face: '100', price: '90', free: '1', need: '5' }).error).toMatch('買送');
    expect(planFromForm({ face: '100', price: '90', need: '0' }).error).toMatch('幾多張');
    expect(planFromForm({ face: '100', price: '90', need: '5', expiry: '30/6' }).error).toMatch('到期日');
  });

  it('round-trips through the form', () => {
    const { plan } = planFromForm({ brand: '示範', face: '120.5', price: '98', need: '10' });
    expect(formFromPlan(plan)).toMatchObject({ face: '120.50', price: '98', need: '10', buy: '', free: '' });
  });
});

describe('budget line', () => {
  it('stores dollars on the task and cents in the plan, due on the expiry date', () => {
    const { plan } = planFromForm({ brand: '示範', face: '100', price: '90', buy: '10', free: '1', need: '23', expiry: '2027-06-30' });
    const t = taskFieldsFor(plan, { eventId: 'e1', eventName: '婚禮', eventDate: '2027-03-14' });
    expect(t).toMatchObject({ title: '餅卡（示範 23 張）', estimatedCost: 1890, actualCost: 1890, dueDate: '2027-06-30', category: 'other' });
    expect(t.cakeCardPlan.payableCents).toBe(189000);
    expect('isCompleted' in t).toBe(false);
    expect(taskFieldsFor({ ...plan, expiryDate: null }, { eventId: 'e1', eventDate: '2027-03-14' }).dueDate).toBe('2027-03-14');
  });
});

describe('expiry reminder', () => {
  it('warns within 30 days and after expiry', () => {
    expect(expiryState('2027-06-30', '2027-05-01')).toEqual({ state: 'ok', days: 60 });
    expect(expiryState('2027-06-30', '2027-06-01')).toEqual({ state: 'soon', days: 29 });
    expect(expiryState('2027-06-30', '2027-06-30')).toEqual({ state: 'soon', days: 0 });
    expect(expiryState('2027-06-30', '2027-07-01')).toEqual({ state: 'expired', days: -1 });
    expect(expiryState(null)).toEqual({ state: 'none', days: null });
  });
});
