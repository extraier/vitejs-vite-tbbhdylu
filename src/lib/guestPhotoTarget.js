/**
 * Guest-mode photo uploads never have currentEvent. The link's
 * event id and owner are on the URL (?e= / ?o=).
 */
export function resolveGuestPhotoTarget({
  isGuestMode,
  guestEventId,
  guestOwnerUid,
  currentEvent,
  dataOwnerUid,
  signedInUid,
}) {
  if (isGuestMode) {
    return {
      eventId: guestEventId || null,
      ownerUid: guestOwnerUid || dataOwnerUid || null,
    };
  }
  return {
    eventId: currentEvent?.id || null,
    ownerUid: currentEvent?._ownerUid || dataOwnerUid || signedInUid || null,
  };
}
