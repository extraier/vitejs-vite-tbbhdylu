/**
 * The RSVP callables against the Firestore emulator. Skipped unless the
 * emulator is running; never touches the live project.
 *
 *   firebase emulators:exec --only firestore --project demo-savetheday-rsvp \
 *     "cd functions && npx vitest run --no-coverage test/rsvp.emulator.test.ts"
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';

const RUN = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const PROJECT = 'demo-savetheday-rsvp';
const ownerUid = 'owner';
const eventId = 'demo-wedding';
const base = `artifacts/savetheday-production/users/${ownerUid}`;

type Call = { run: (req: unknown) => Promise<Record<string, unknown>> };

describe.skipIf(!RUN)('RSVP on the Firestore emulator', () => {
  let db: Firestore;
  let fns: Record<'respondToRsvp' | 'saveRsvpSettings' | 'getGuestPortalBootstrap' | 'saveInvitationTheme' | 'saveInvitationContent' | 'uploadInvitationMedia', Call>;

  const call = (name: keyof typeof fns, uid: string, data: Record<string, unknown> = {}) =>
    fns[name].run({ auth: { uid }, data: { ownerUid, eventId, ...data } });
  const guest = async (id: string) =>
    (await db.doc(`${base}/events/${eventId}/guests/${id}`).get()).data();
  const publicRef = () => db.doc(`${base}/events/${eventId}/guestExperience/public`);

  beforeAll(async () => {
    const host = process.env.FIRESTORE_EMULATOR_HOST || '';
    if (!host.includes('127.0.0.1') && !host.includes('localhost')) {
      throw new Error(`Refusing to run against ${host}`);
    }
    process.env.GCLOUD_PROJECT = PROJECT;
    // No storage emulator here: point storage at a closed port so the
    // unused-file cleanup fails fast (it is best-effort by design).
    process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9';
    if (getApps().length === 0) initializeApp({ projectId: PROJECT, storageBucket: 'demo-bucket' });
    db = getFirestore();
    fns = (await import('../src/guestExperience')) as unknown as typeof fns;
  });

  beforeEach(async () => {
    await db.recursiveDelete(db.doc(base));
    await db.doc(`${base}/events/${eventId}`).set({ name: '示範婚禮', coOwners: ['partner'] });
    for (const [id, headCount] of [['a', 2], ['b', 1]] as const) {
      await db.doc(`${base}/events/${eventId}/guests/${id}`).set({
        guestId: `code-${id}`, eventId, name: `示範嘉賓${id}`, headCount, tableNumber: '1',
      });
      await db.doc(`${base}/guestLinks/phone-${id}`).set({
        ownerUid, eventId, guestId: `code-${id}`, guestDocId: id,
        redeemedByUid: `phone-${id}`, expiresAt: Date.now() + 3_600_000,
      });
    }
  });

  afterAll(async () => {
    // Test files share one process; leave no closed connection behind.
    await Promise.all(getApps().map(deleteApp));
  });

  const open = (extra = {}) =>
    call('saveRsvpSettings', ownerUid, {
      enabled: true, deadlineDate: '2099-12-31', mealOptions: ['中餐', '素食'], allowNote: true, ...extra,
    });

  it('saves a reply for two and shows it on the next visit', async () => {
    await open();
    const result = await call('respondToRsvp', 'phone-a', {
      status: 'attending', partySize: 2, mealChoice: '素食', note: '一位小朋友',
    });
    expect(result).toEqual({ ok: true, status: 'attending', partySize: 2, ceremony: null });
    const { guest: seen } = await call('getGuestPortalBootstrap', 'phone-a');
    expect(seen).toMatchObject({
      invitedCount: 2, rsvpStatus: 'attending', rsvpPartySize: 2, rsvpMealChoice: '素食', rsvpNote: '一位小朋友',
    });
    // The rest of the row is untouched.
    expect(await guest('a')).toMatchObject({ name: '示範嘉賓a', headCount: 2, tableNumber: '1' });
  });

  it('lets the guest change the reply, and caps it at the invited count', async () => {
    await open();
    await call('respondToRsvp', 'phone-a', { status: 'attending', partySize: 8 });
    expect((await guest('a'))!.rsvpPartySize).toBe(2);
    await call('respondToRsvp', 'phone-a', { status: 'declined', partySize: 2 });
    expect(await guest('a')).toMatchObject({ rsvpStatus: 'declined', rsvpPartySize: 0 });
  });

  it('never writes to another guest, whatever the request names', async () => {
    await open();
    await call('respondToRsvp', 'phone-b', {
      status: 'attending', partySize: 1, guestId: 'code-a', guestDocId: 'a',
    });
    expect((await guest('a'))!.rsvpStatus).toBeUndefined();
    expect((await guest('b'))!.rsvpStatus).toBe('attending');
  });

  it('asks the ceremony separately when the couple turns it on', async () => {
    await open({ askCeremony: true });
    expect((await publicRef().get()).data()?.rsvp?.askCeremony).toBe(true);
    await expect(call('respondToRsvp', 'phone-a', { status: 'attending', partySize: 2 }))
      .rejects.toMatchObject({ code: 'invalid-argument' });
    const result = await call('respondToRsvp', 'phone-a', { status: 'declined', ceremony: 'attending' });
    expect(result).toMatchObject({ status: 'declined', partySize: 0, ceremony: 'attending' });
    expect(await guest('a')).toMatchObject({ rsvpStatus: 'declined', rsvpCeremonyStatus: 'attending' });
    const { guest: seen } = await call('getGuestPortalBootstrap', 'phone-a');
    expect(seen).toMatchObject({ rsvpCeremonyStatus: 'attending' });
    // Turned off again, a ceremony answer sent anyway is not stored.
    await open();
    await call('respondToRsvp', 'phone-a', { status: 'attending', partySize: 1, ceremony: 'declined' });
    expect(await guest('a')).toMatchObject({ rsvpStatus: 'attending', rsvpCeremonyStatus: null });
  });

  it('saves the invitation theme for the couple only, keeping the RSVP block', async () => {
    await open();
    await call('saveInvitationTheme', 'partner', { templateId: 'hongbao' });
    const pub = (await publicRef().get()).data();
    expect(pub?.theme?.templateId).toBe('hongbao');
    expect(pub?.rsvp?.enabled).toBe(true);
    await expect(call('saveInvitationTheme', 'phone-a', { templateId: 'ivory' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(call('saveInvitationTheme', ownerUid, { templateId: 'neon' }))
      .rejects.toMatchObject({ code: 'invalid-argument' });
    expect((await publicRef().get()).data()?.theme?.templateId).toBe('hongbao');
  });

  it('saves invitation photos, story and music for the couple only', async () => {
    await open();
    const media = (name: string) =>
      `https://firebasestorage.googleapis.com/v0/b/demo-bucket/o/${encodeURIComponent(`invitation-public/${ownerUid}/${eventId}/${name}`)}?alt=media&token=0f8b3c1e-2d4a-4b6c-9e8f-a1b2c3d4e5f6`;
    const content = {
      coverUrl: media('c.jpg'),
      story: { title: '我們的故事', text: '喺圖書館識。', photos: [media('p1.jpg'), 'https://example.com/x.jpg'] },
      music: { url: media('m.mp3'), title: '示範歌' },
    };
    await call('saveInvitationContent', 'partner', { content });
    const pub = (await publicRef().get()).data();
    expect(pub?.theme?.coverUrl).toBe(media('c.jpg'));
    expect(pub?.story).toEqual({ title: '我們的故事', text: '喺圖書館識。', photos: [media('p1.jpg')] });
    expect(pub?.music).toEqual({ url: media('m.mp3'), title: '示範歌' });
    expect(pub?.rsvp?.enabled).toBe(true);
    const draft = (await db.doc(`${base}/events/${eventId}/guestExperience/draft`).get()).data();
    expect(draft?.story?.photos).toEqual([media('p1.jpg')]);
    await expect(call('saveInvitationContent', 'phone-a', { content: { story: { text: 'x' } } }))
      .rejects.toMatchObject({ code: 'permission-denied' });
  }, 60_000);

  it('locks own photos and music until this wedding is unlocked', async () => {
    const upload = () => call('uploadInvitationMedia', 'partner', { base64: Buffer.from('not media').toString('base64') });
    await expect(upload()).rejects.toMatchObject({ code: 'permission-denied' });
    // An approved IG post for another wedding does not count.
    await db.doc(`${base}/unlocks/ct-other`).set({ type: 'custom-template', source: 'social-proof', eventId: 'other-event', grantedAt: Date.now(), expiresAt: null });
    await expect(upload()).rejects.toMatchObject({ code: 'permission-denied' });
    // One for this wedding passes the lock; the bytes are then refused as not media.
    await db.doc(`${base}/unlocks/ct-this`).set({ type: 'custom-template', source: 'social-proof', eventId, grantedAt: Date.now(), expiresAt: null });
    await expect(upload()).rejects.toMatchObject({ code: 'invalid-argument' });
  }, 60_000);

  it('refuses a caller without a guest link, including the owner in preview', async () => {
    await open();
    await expect(call('respondToRsvp', ownerUid, { status: 'attending' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
    await expect(call('respondToRsvp', 'stranger', { status: 'attending' }))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });

  it.each([
    ['timestamp', () => Timestamp.fromMillis(Date.now() - 1000)],
    ['number', () => Date.now() - 1000],
    ['plain seconds', () => ({ seconds: Math.floor(Date.now() / 1000) - 10 })],
  ])('refuses a late reply when the deadline is stored as a %s', async (_name, deadline) => {
    await publicRef().set({ rsvp: { enabled: true, deadlineAt: deadline() } });
    await expect(call('respondToRsvp', 'phone-a', { status: 'attending' }))
      .rejects.toMatchObject({ code: 'deadline-exceeded' });
    expect((await guest('a'))!.rsvpStatus).toBeUndefined();
  });

  it('refuses replies while RSVP is off or was never set up', async () => {
    await expect(call('respondToRsvp', 'phone-a', { status: 'attending' }))
      .rejects.toMatchObject({ code: 'failed-precondition' });
    await open({ enabled: false });
    await expect(call('respondToRsvp', 'phone-a', { status: 'attending' }))
      .rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('does not bring a deleted guest back', async () => {
    await open();
    await db.doc(`${base}/events/${eventId}/guests/a`).delete();
    await expect(call('respondToRsvp', 'phone-a', { status: 'attending' }))
      .rejects.toMatchObject({ code: 'not-found' });
    expect(await guest('a')).toBeUndefined();
  });

  it('lets a partner change settings without touching published details, and nobody else', async () => {
    await publicRef().set({ hero: { coupleNames: '甲 & 乙' } });
    await call('saveRsvpSettings', 'partner', { enabled: true, deadlineDate: '2099-12-31' });
    expect((await publicRef().get()).data()).toMatchObject({
      hero: { coupleNames: '甲 & 乙' }, rsvp: { enabled: true, maxPartySize: 10 },
    });
    await expect(call('saveRsvpSettings', 'phone-a', { enabled: false }))
      .rejects.toMatchObject({ code: 'permission-denied' });
  });
});
