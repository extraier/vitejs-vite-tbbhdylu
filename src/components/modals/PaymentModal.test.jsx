import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  onSnapshot: vi.fn((_q, ok) => {
    ok({ docs: [] });
    return () => {};
  }),
}));

vi.mock('../../lib/firebase', () => ({
  db: {},
  appId: 'savetheday-production',
}));

import { PaymentModal } from './PaymentModal';

describe('PaymentModal amount buttons', () => {
  it('disables the amounts while the callable is in flight', async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    render(
      <PaymentModal
        isOpen
        onClose={() => {}}
        onSend={() => pending}
        ownerUid="owner"
        eventId="event"
      />,
    );
    const button = await screen.findByRole('button', { name: '$800' });
    await act(async () => {
      fireEvent.click(button);
    });
    const pendingButtons = screen.getAllByRole('button', { name: '發送中…' });
    expect(pendingButtons).toHaveLength(3);
    pendingButtons.forEach((el) => expect(el.disabled).toBe(true));
    await act(async () => {
      release();
      await pending;
    });
  });
});
