import { describe, expect, it } from 'vitest';
import { resolveGuestPhotoTarget } from './guestPhotoTarget';

describe('resolveGuestPhotoTarget', () => {
  it('uses the guest link event when currentEvent is unset', () => {
    expect(resolveGuestPhotoTarget({
      isGuestMode: true,
      guestEventId: 'evt-from-link',
      guestOwnerUid: 'owner-from-link',
      currentEvent: null,
      dataOwnerUid: 'owner-from-link',
      signedInUid: 'anon',
    })).toEqual({
      eventId: 'evt-from-link',
      ownerUid: 'owner-from-link',
    });
  });

  it('uses the open event for the couple', () => {
    expect(resolveGuestPhotoTarget({
      isGuestMode: false,
      guestEventId: null,
      guestOwnerUid: null,
      currentEvent: { id: 'evt-open', _ownerUid: 'couple' },
      dataOwnerUid: 'couple',
      signedInUid: 'couple',
    })).toEqual({
      eventId: 'evt-open',
      ownerUid: 'couple',
    });
  });
});
