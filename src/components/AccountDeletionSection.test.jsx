import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('../lib/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => vi.fn() }));

import { AccountDeletionSection } from './AccountDeletionSection';
import { DeleteAccountPage } from '../screens/DeleteAccountPage';

describe('刪除帳戶', () => {
  it('does not call the server until the confirm text is 刪除', () => {
    const requestDeletion = vi.fn(() => new Promise(() => {}));
    render(<AccountDeletionSection requestDeletion={requestDeletion} />);
    const button = screen.getByTestId('delete-account-submit');
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('delete-account-confirm'), { target: { value: 'delete' } });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(requestDeletion).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId('delete-account-confirm'), { target: { value: '刪除' } });
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(requestDeletion).toHaveBeenCalledWith('刪除');
  });

  it('explains the public deletion page', () => {
    render(<DeleteAccountPage />);
    expect(screen.getByRole('heading', { name: '刪除帳戶' })).toBeTruthy();
    expect(screen.getByText(/輸入「刪除」/)).toBeTruthy();
    expect(screen.getByText(/付款收據/)).toBeTruthy();
    expect(screen.getByText(/另一位新人的婚禮會留低/)).toBeTruthy();
  });
});
