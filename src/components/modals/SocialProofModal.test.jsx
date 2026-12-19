import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const calls = vi.hoisted(() => ({ log: [] }));
vi.mock('../../lib/firebase', () => ({ functions: {}, storage: {}, db: {}, auth: {}, appId: 'demo' }));
vi.mock('firebase/storage', () => ({ ref: vi.fn(), uploadBytes: vi.fn(), getDownloadURL: vi.fn() }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_f, name) => async (data) => {
    calls.log.push([name, data]);
    if (name === 'listSocialProofs') return { data: { ok: true, rows: [] } };
    return { data: { proofId: 'p1', estimatedReviewTime: '24 小時內' } };
  },
}));

import { SocialProofModal } from './SocialProofModal';

afterEach(() => { cleanup(); calls.log.length = 0; });

const submitCall = () => calls.log.find(([n]) => n === 'submitSocialProof');

describe('SocialProofModal', () => {
  it('sends the wedding the unlock is for', async () => {
    render(<SocialProofModal isOpen onClose={() => {}} ownerUid="o1" eventId="e1" initialType="custom-template" />);
    fireEvent.change(screen.getByPlaceholderText('https://www.instagram.com/p/...'), { target: { value: 'https://www.instagram.com/stories/x/1' } });
    fireEvent.submit(screen.getByPlaceholderText('https://www.instagram.com/p/...').closest('form'));
    await waitFor(() => expect(submitCall()).toBeTruthy());
    expect(submitCall()[1]).toMatchObject({ unlockType: 'custom-template', eventId: 'e1' });
  });

  it('asks which wedding when the couple has more than one', async () => {
    render(<SocialProofModal isOpen onClose={() => {}} ownerUid="o1" events={[{ id: 'e1', name: '甲' }, { id: 'e2', name: '乙' }]} />);
    const url = screen.getByPlaceholderText('https://www.instagram.com/p/...');
    fireEvent.change(url, { target: { value: 'https://www.instagram.com/p/x' } });
    const send = screen.getByRole('button', { name: /提交社交證明/ });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/解鎖邊場婚禮/), { target: { value: 'e2' } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await waitFor(() => expect(submitCall()).toBeTruthy());
    expect(submitCall()[1].eventId).toBe('e2');
  });
});
