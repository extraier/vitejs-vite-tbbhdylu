import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CakeCardPlanner } from './CakeCardPlanner';

afterEach(() => cleanup());

const guests = [
  { id: 'a', name: '示範甲', group: '男家親戚', headCount: 3, cakeCardQty: 2 },
  { id: 'b', name: '示範乙', group: '男家親戚', headCount: 1 },
  { id: 'c', name: '示範丙', group: '女家朋友', headCount: 2, cakeCardQty: 1 },
];
const props = (over = {}) => ({ guests, canEdit: true, onSavePlan: vi.fn(async () => {}), onSetQty: vi.fn(), onSetAllQty: vi.fn(async () => {}), ...over });

describe('CakeCardPlanner', () => {
  it('suggests the allocated count and saves the worked-out plan', async () => {
    const p = props();
    render(<CakeCardPlanner {...p} />);
    expect(screen.getByLabelText('要幾多張')).toHaveValue('3');
    fireEvent.change(screen.getByLabelText('每張面值（HK$）'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('每張實際售價（HK$）'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('買幾多張…'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('…送幾多張'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('要幾多張'), { target: { value: '23' } });
    expect(screen.getByTestId('cake-quote')).toHaveTextContent('21 張');
    expect(screen.getByTestId('cake-quote')).toHaveTextContent('HK$1,890');
    fireEvent.click(screen.getByRole('button', { name: '存入預算' }));
    await waitFor(() => expect(p.onSavePlan).toHaveBeenCalledTimes(1));
    expect(p.onSavePlan.mock.calls[0][0]).toMatchObject({ paid: 21, vouchers: 23, payableCents: 189000 });
  });

  it('shows an error instead of saving bad input', () => {
    const p = props();
    render(<CakeCardPlanner {...p} />);
    fireEvent.click(screen.getByRole('button', { name: '存入預算' }));
    expect(screen.getByRole('alert')).toHaveTextContent('面值');
    expect(p.onSavePlan).not.toHaveBeenCalled();
  });

  it('updates rather than adds once saved, and flags over-allocation and expiry', () => {
    const plan = { brand: '示範', faceValueCents: 10000, priceCents: 9000, buy: 0, free: 0, need: 2, paid: 2, freeCards: 0, vouchers: 2, payableCents: 18000, averageCents: 9000, expiryDate: '2000-01-01' };
    render(<CakeCardPlanner {...props()} task={{ id: 'cake-cards', cakeCardPlan: plan }} />);
    expect(screen.getByRole('button', { name: '更新預算' })).toBeInTheDocument();
    expect(screen.getByTestId('cake-allocation')).toHaveTextContent('2 戶 · 已分配 3 / 到手 2 張');
    expect(screen.getByText('分配多過到手 1 張，要加買或者減少分配。')).toBeInTheDocument();
    expect(screen.getByText(/已經喺 2000-01-01 到期/)).toBeInTheDocument();
  });

  it('ticks, steps and bulk-sets guest quantities', () => {
    const p = props();
    render(<CakeCardPlanner {...p} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /示範乙/ }));
    expect(p.onSetQty).toHaveBeenLastCalledWith('b', 1);
    fireEvent.click(screen.getByRole('button', { name: '示範甲 多一張' }));
    expect(p.onSetQty).toHaveBeenLastCalledWith('a', 3);
    fireEvent.click(screen.getByRole('checkbox', { name: /示範丙/ }));
    expect(p.onSetQty).toHaveBeenLastCalledWith('c', 0);
    fireEvent.click(screen.getByRole('button', { name: '全部每戶一張' }));
    expect(p.onSetAllQty).toHaveBeenCalledWith(1);
    fireEvent.change(screen.getByPlaceholderText('搵賓客'), { target: { value: '丙' } });
    expect(screen.queryByText('示範甲')).toBeNull();
  });
});
