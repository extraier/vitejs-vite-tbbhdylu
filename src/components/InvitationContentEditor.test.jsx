import { afterEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const save = vi.fn(async ({ content }) => content);
const upload = vi.fn(async () => 'https://firebasestorage.googleapis.com/v0/b/x/o/new.jpg?alt=media&token=t');
vi.mock('../lib/invitationMedia', async (orig) => ({
  ...(await orig()),
  saveInvitationContent: (args) => save(args),
  uploadInvitationMedia: (args) => upload(args),
  photoToBase64: async () => 'AAAA',
}));

const ent = vi.hoisted(() => ({ value: { loading: false, error: null, features: { customInvitation: true } } }));
vi.mock('../hooks/useEventEntitlement', () => ({ useEventEntitlement: () => ent.value }));

const { InvitationContentEditor } = await import('./InvitationContentEditor');

afterEach(() => {
  cleanup(); save.mockClear(); upload.mockClear();
  ent.value = { loading: false, error: null, features: { customInvitation: true } };
});

const experience = { theme: { templateId: 'hongbao', coverUrl: null }, story: { title: '', text: '', photos: [] }, music: null };

describe('InvitationContentEditor', () => {
  it('saves only when something changed, with the edited story', async () => {
    const onToast = vi.fn();
    render(<InvitationContentEditor ownerUid="o1" eventId="e1" experience={experience} onToast={onToast} />);
    const button = screen.getByRole('button', { name: '儲存喜帖內容' });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/內容/), { target: { value: '喺圖書館識。' } });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toMatchObject({ ownerUid: 'o1', eventId: 'e1', content: { story: { text: '喺圖書館識。' } } });
    await waitFor(() => expect(onToast).toHaveBeenCalled());
  });

  it('uploads a picked cover photo and shows it before saving', async () => {
    const { container } = render(<InvitationContentEditor ownerUid="o1" eventId="e1" experience={experience} />);
    const input = container.querySelector('input[type=file][accept="image/*"]:not([multiple])');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByAltText('封面相')).toBeInTheDocument());
    expect(upload).toHaveBeenCalledWith({ ownerUid: 'o1', eventId: 'e1', base64: 'AAAA' });
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByText('有未儲存嘅改動')).toBeInTheDocument();
  });

  it('tells the couple that guests with the link can see the media', () => {
    render(<InvitationContentEditor ownerUid="o1" eventId="e1" experience={experience} />);
    expect(screen.getByText('相片同音樂會放喺喜帖度，有喜帖連結嘅人都睇到、聽到。')).toBeInTheDocument();
  });

  it('locks own photo and music uploads until the wedding is unlocked, story text stays free', async () => {
    ent.value = { loading: false, error: null, features: { customInvitation: false } };
    const onRequestUnlock = vi.fn();
    const { container } = render(<InvitationContentEditor ownerUid="o1" eventId="e1" experience={experience} onRequestUnlock={onRequestUnlock} />);
    expect(screen.getByTestId('invitation-media-lock')).toBeInTheDocument();
    expect(container.querySelector('input[type=file]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '解鎖呢場婚禮' }));
    expect(onRequestUnlock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText(/內容/), { target: { value: '文字免費' } });
    expect(screen.getByRole('button', { name: '儲存喜帖內容' })).toBeEnabled();
  });

  it('shows the lock when the server refuses an upload', async () => {
    ent.value = { loading: false, error: 'not-found', features: { customInvitation: false } };
    upload.mockRejectedValueOnce(new Error('custom invitation locked'));
    const { container } = render(<InvitationContentEditor ownerUid="o1" eventId="e1" experience={experience} />);
    expect(screen.queryByTestId('invitation-media-lock')).toBeNull();
    const input = container.querySelector('input[type=file][accept="image/*"]:not([multiple])');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
    await waitFor(() => expect(screen.getByTestId('invitation-media-lock')).toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('要先解鎖');
  });
});
