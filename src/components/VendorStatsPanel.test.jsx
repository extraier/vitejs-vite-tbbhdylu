import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { VendorStatsPanel } from './VendorStatsPanel';

vi.mock('../lib/vendorStats', () => ({ fetchMyVendorStats: vi.fn() }));

const metric = (total, last30d) => ({ total, last30d, monthly: [] });
const sample = {
  generatedAt: Date.UTC(2026, 11, 11, 8, 0, 0),
  unavailable: ['saves'],
  metrics: {
    profileViews: metric(120, 34),
    portfolioViews: metric(80, 12),
    contactClicks: metric(9, 3),
    saves: metric(0, 0),
    inquiries: metric(5, 2),
    quotes: metric(4, 1),
    deals: metric(2, null),
  },
};

describe('VendorStatsPanel', () => {
  it('shows 30-day headline with total, deals as total, and marks unavailable metrics', async () => {
    const loader = vi.fn().mockResolvedValue(sample);
    render(<VendorStatsPanel loader={loader} />);
    await waitFor(() => expect(screen.getByTestId('vendor-stat-profileViews').textContent).toContain('34'));
    expect(screen.getByTestId('vendor-stat-profileViews').textContent).toContain('累計 120');
    expect(screen.getByTestId('vendor-stat-deals').textContent).toContain('2');
    expect(screen.getByTestId('vendor-stat-deals').textContent).toContain('累計');
    expect(screen.getByTestId('vendor-stat-saves').textContent).toContain('暫時未有數據');
    expect(loader).toHaveBeenCalledWith({ refresh: false });
  });

  it('refresh button forces a server recompute', async () => {
    const loader = vi.fn().mockResolvedValue(sample);
    render(<VendorStatsPanel loader={loader} />);
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText('重新整理商戶數據').disabled).toBe(false));
    fireEvent.click(screen.getByLabelText('重新整理商戶數據'));
    await waitFor(() => expect(loader).toHaveBeenLastCalledWith({ refresh: true }));
  });

  it('shows an error message when the callable fails', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('未搵到商戶檔案。'));
    render(<VendorStatsPanel loader={loader} />);
    expect((await screen.findByRole('alert')).textContent).toContain('未搵到商戶檔案。');
  });
});
