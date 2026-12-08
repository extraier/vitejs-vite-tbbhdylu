import { describe, expect, it } from 'vitest';
import { resolveCheckInEvent, resolveCheckInOwner } from './checkInTarget';

describe('resolveCheckInOwner', () => {
  it('uses the couple uid for a helper, not the helper uid', () => {
    expect(resolveCheckInOwner({
      row: { id: 'gst-0020', eventId: 'wd-wedding' },
      userRole: 'helper',
      helperOwnerUid: 'wd-owner-a',
      dataOwnerUid: 'wd-helper-1',
      userUid: 'wd-helper-1',
    })).toBe('wd-owner-a');
  });

  it('keeps the guest-mode owner from the link', () => {
    expect(resolveCheckInOwner({
      row: { isGuestMode: true, qOwner: 'wd-owner-a' },
      userRole: 'guest_portal',
      helperOwnerUid: null,
      dataOwnerUid: 'anon',
      userUid: 'anon',
    })).toBe('wd-owner-a');
  });

  it('keeps the couple path for the owner reception desk', () => {
    expect(resolveCheckInOwner({
      row: { id: 'gst-0020' },
      userRole: 'reception',
      helperOwnerUid: null,
      dataOwnerUid: 'wd-owner-a',
      userUid: 'wd-owner-a',
    })).toBe('wd-owner-a');
  });
});

describe('resolveCheckInEvent', () => {
  it('prefers the guest row event, then the helper assignment', () => {
    expect(resolveCheckInEvent({
      row: { eventId: 'wd-wedding' },
      userRole: 'helper',
      helperEventId: 'other',
      guestQueryEventId: null,
      currentEventId: null,
    })).toBe('wd-wedding');
    expect(resolveCheckInEvent({
      row: {},
      userRole: 'helper',
      helperEventId: 'wd-wedding',
      guestQueryEventId: null,
      currentEventId: null,
    })).toBe('wd-wedding');
  });
});
