// Which Firestore tree a reception check-in writes to.
//
// Helpers do not own the wedding, and App never sets currentEvent
// for them. Falling back to the signed-in uid sends the batch at
// /users/{helperUid}/..., which the rules reject.

export function resolveCheckInOwner({
  row,
  userRole,
  helperOwnerUid,
  dataOwnerUid,
  userUid,
}) {
  if (row?.isGuestMode && row.qOwner) return row.qOwner;
  if (userRole === 'helper' && helperOwnerUid) return helperOwnerUid;
  return dataOwnerUid || userUid || null;
}

export function resolveCheckInEvent({
  row,
  userRole,
  helperEventId,
  guestQueryEventId,
  currentEventId,
}) {
  if (row?.eventId) return row.eventId;
  if (guestQueryEventId) return guestQueryEventId;
  if (userRole === 'helper' && helperEventId) return helperEventId;
  return currentEventId || null;
}
