import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { VendorProfileEdit } from './VendorProfileEdit';

vi.mock('../lib/firebase', () => ({
  functions: {},
  db: {},
  auth: {},
  appId: 'test-app',
  storage: {},
}));

vi.mock('../lib/portfolioUpload', () => ({
  uploadPortfolioImages: vi.fn(),
  portfolioUploadConfigured: () => false,
}));

describe('VendorProfileEdit price preview', () => {
  it('follows the typed maximum instead of staying at $0 - $0', () => {
    render(
      <VendorProfileEdit
        vendor={{ name: '測試商戶', priceMin: 0, currency: 'HKD' }}
        user={{ uid: 'vendor-1' }}
        onBack={() => {}}
        onSaved={() => {}}
      />,
    );
    expect(screen.getByTestId('vendor-price-preview').textContent).toBe('請輸入最高價');
    expect(screen.queryByText('商戶專頁管理 (Profile Builder)')).toBeNull();
    expect(screen.getByText('商戶專頁管理')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('最高價'), { target: { value: '18000' } });
    expect(screen.getByTestId('vendor-price-preview').textContent).toBe('HKD $0 - $18,000');
  });
});
