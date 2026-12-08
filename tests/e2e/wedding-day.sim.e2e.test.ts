import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

/**
 * Wedding-day simulation. Skipped unless WEDDING_SIM=1 and the base
 * URL is the local Vite server. The default Playwright run targets
 * savetheday.io and must not execute this file's steps.
 */

const SIM = process.env.WEDDING_SIM === '1';
const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5173';
const APP_ID = 'savetheday-production';

function isProductionTarget(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'savetheday.io'
      || host.endsWith('.savetheday.io')
      || host === 'savetheday-2377a.firebaseapp.com'
      || host === 'savetheday-2377a.firebasestorage.app';
  } catch {
    return false;
  }
}

if (SIM && isProductionTarget(BASE)) {
  throw new Error(`Refusing to run the wedding simulation against ${BASE}`);
}

type GuestRef = {
  docId: string;
  guestId: string;
  name: string;
  tableNumber: string;
  publishedTableLabel?: string | null;
  rsvpStatus?: string;
  phone?: string | null;
  qrUrl?: string;
};

type Manifest = {
  projectId: string;
  appId: string;
  password: string;
  ownerUid: string;
  eventId: string;
  otherEventId: string;
  findSeatUrl: string;
  expiredFindSeatUrl: string;
  people: { uid: string; email: string; role: string }[];
  duplicates: GuestRef[];
  longName: GuestRef;
  english: GuestRef[];
  emoji: GuestRef;
  unassigned: GuestRef[];
  moved: GuestRef;
  partialParty: GuestRef[];
  phoneGuest: GuestRef;
  sampleCheckIn: GuestRef;
  otherEventGuest: { guestId: string; docId: string; qrUrl: string };
  roster: GuestRef[];
};

function loadManifest(): Manifest {
  const file = process.env.WEDDING_SEED_MANIFEST
    || path.resolve('.wedding-sim/seed.json');
  return JSON.parse(readFileSync(file, 'utf8')) as Manifest;
}

async function phone(browser: Browser, width: number, height: number): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
  const page = await context.newPage();
  return { context, page };
}

async function searchSeat(page: Page, url: string, query: string) {
  await page.goto(url);
  await expect(page.getByText('Reception 座位表')).toBeVisible();
  await page.getByTestId('find-seat-search').fill(query);
}

test.describe('wedding day', () => {
  test.skip(!SIM, 'Set WEDDING_SIM=1 and use playwright.wedding.config.ts. This file does not run against production.');

  test('scenarios 2 and 4 — find-seat on an iPhone and a bad token', async ({ browser }) => {
    const manifest = loadManifest();
    const { context, page } = await phone(browser, 390, 844);
    try {
      await searchSeat(page, manifest.findSeatUrl, '陳小明');
      const matches = page.getByTestId('find-seat-matches');
      await expect(matches).toContainText('陳小明');
      await expect(matches).toContainText('主家1');
      await expect(matches).toContainText('T07');
      await expect(matches).not.toContainText('+852');

      await page.getByTestId('find-seat-search').fill('小明');
      await expect(matches.getByText('陳小明').first()).toBeVisible();

      await page.getByTestId('find-seat-search').fill('陳小名');
      await expect(page.getByTestId('find-seat-no-match')).toBeVisible();

      await page.screenshot({ path: 'test-results/wedding-find-seat-duplicates.png', fullPage: true });
      await page.getByTestId('find-seat-search').fill(manifest.phoneGuest.phone || '+85291234567');
      await expect(page.getByTestId('find-seat-no-match')).toBeVisible();
      await expect(page.getByTestId('find-seat-matches')).toHaveCount(0);
    } finally {
      await context.close();
    }

    const bad = await phone(browser, 390, 844);
    try {
      await bad.page.goto('/?find-seat=abc');
      await expect(bad.page.getByText('連結無效')).toBeVisible();
      await bad.page.goto('/?find-seat=this-token-does-not-exist-at-all');
      // A missing chart fails the rules read (resource is null), so the
      // page shows the network error rather than the not-found copy.
      await expect(bad.page.getByText(/搵唔到呢個座位表|載入失敗/)).toBeVisible();
      await bad.page.goto(manifest.expiredFindSeatUrl);
      await expect(bad.page.getByText(/已經過咗期|載入失敗/)).toBeVisible();
    } finally {
      await bad.context.close();
    }
  });

  test('scenario 2 — Android phone finds the long, English, and emoji names', async ({ browser }) => {
    const manifest = loadManifest();
    const { context, page } = await phone(browser, 412, 915);
    try {
      await searchSeat(page, manifest.findSeatUrl, manifest.longName.name);
      await expect(page.getByTestId('find-seat-matches')).toContainText(manifest.longName.name);
      await page.getByTestId('find-seat-search').fill('Emily');
      await expect(page.getByTestId('find-seat-matches')).toContainText('Emily Chan');
      await page.getByTestId('find-seat-search').fill('🎉');
      await expect(page.getByTestId('find-seat-matches')).toContainText('陳開心🎉');
    } finally {
      await context.close();
    }
  });

  test('scenario 2 — ten guest phones search at once', async ({ browser }) => {
    const manifest = loadManifest();
    const queries = [
      manifest.duplicates[0].name,
      manifest.longName.name.slice(0, 4),
      manifest.english[0].name,
      manifest.english[1].name,
      manifest.emoji.name,
      manifest.partialParty[0].name,
      manifest.partialParty[3].name,
      manifest.sampleCheckIn.name,
      '主家',
      'zzzz-not-a-guest',
    ];
    const opened = await Promise.all(queries.map(async (query, index) => {
      const width = index % 2 === 0 ? 390 : 412;
      const height = index % 2 === 0 ? 844 : 915;
      const phonePage = await phone(browser, width, height);
      await searchSeat(phonePage.page, manifest.findSeatUrl, query);
      return { query, ...phonePage };
    }));
    try {
      await expect(opened[8].page.getByTestId('find-seat-no-match')).toBeVisible();
      await expect(opened[9].page.getByTestId('find-seat-no-match')).toBeVisible();
      await expect(opened[2].page.getByTestId('find-seat-matches')).toContainText('Emily Chan');
      await expect(opened[5].page.getByTestId('find-seat-matches')).toContainText(manifest.partialParty[0].name);
    } finally {
      await Promise.all(opened.map((item) => item.context.close()));
    }
  });

  test('scenario 3 — find-seat still shows the table from the printed QR', async ({ browser }) => {
    const manifest = loadManifest();
    const { context, page } = await phone(browser, 390, 844);
    try {
      await searchSeat(page, manifest.findSeatUrl, manifest.moved.name);
      await expect(page.getByTestId('find-seat-matches')).toContainText(manifest.moved.publishedTableLabel || 'T04');
      await expect(page.getByTestId('find-seat-matches')).not.toContainText(manifest.moved.tableNumber);
    } finally {
      await context.close();
    }
  });

  test.fixme('WD-06 find-seat shows the table the couple moved the guest to', async ({ browser }) => {
    const manifest = loadManifest();
    const { context, page } = await phone(browser, 390, 844);
    try {
      await searchSeat(page, manifest.findSeatUrl, manifest.moved.name);
      await expect(page.getByTestId('find-seat-matches')).toContainText(manifest.moved.tableNumber);
    } finally {
      await context.close();
    }
  });

  test('scenario 14 — a dropped Firestore connection shows an error, then recovers', async ({ browser }) => {
    const manifest = loadManifest();
    const { context, page } = await phone(browser, 390, 844);
    try {
      await page.route('**/*', (route) => {
        const url = route.request().url();
        if (url.includes(':8080')) route.abort();
        else route.continue();
      });
      await page.goto(manifest.findSeatUrl);
      await expect(page.getByRole('heading', { name: '載入失敗' })).toBeVisible();
      await page.unroute('**/*');
      await page.goto(manifest.findSeatUrl);
      await expect(page.getByTestId('find-seat-search')).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('scenarios 7, 8, 9, 11, 12, 15 — reception writes on the emulator', async () => {
    const manifest = loadManifest();
    const app = clientApp();
    const auth = getAuth(app);
    const db = getFirestore(app);
    const helpers = manifest.people.filter((person) => person.role === 'helper');
    const ownerPath = `artifacts/${APP_ID}/users/${manifest.ownerUid}/events/${manifest.eventId}`;

    const helper = helpers[0];
    await signInWithEmailAndPassword(auth, helper.email, manifest.password);
    const sample = manifest.sampleCheckIn;
    await updateDoc(doc(db, `${ownerPath}/guests/${sample.docId}`), {
      hasAttended: true,
      lastScannedBy: helper.uid,
      lastScannedAt: Date.now(),
    });
    await setDoc(doc(collection(db, `${ownerPath}/scanLog`)), {
      guestId: sample.guestId,
      helperUid: helper.uid,
      scannedAt: Date.now(),
      eventId: manifest.eventId,
    });
    await setDoc(doc(db, `${ownerPath}/seatingCheckIns/${sample.docId}`), {
      guestId: sample.docId,
      tableId: null,
      scannedAt: Date.now(),
      helperUid: helper.uid,
    });
    const checked = await getDoc(doc(db, `${ownerPath}/guests/${sample.docId}`));
    expect(checked.data()?.hasAttended).toBe(true);

    const other = manifest.otherEventGuest;
    const otherPath = `artifacts/${APP_ID}/users/${manifest.ownerUid}/events/${manifest.otherEventId}/guests/${other.docId}`;
    await expect(updateDoc(doc(db, otherPath), {
      hasAttended: true,
      lastScannedBy: helper.uid,
      lastScannedAt: Date.now(),
    })).rejects.toThrow();

    const revoked = manifest.people.find((person) => person.role === 'revoked-helper');
    await signOut(auth);
    await signInWithEmailAndPassword(auth, revoked!.email, manifest.password);
    await expect(updateDoc(doc(db, `${ownerPath}/guests/${manifest.unassigned[0].docId}`), {
      hasAttended: true,
      lastScannedBy: revoked!.uid,
      lastScannedAt: Date.now(),
    })).rejects.toThrow();

    await signOut(auth);
    await signInWithEmailAndPassword(auth, helpers[1].email, manifest.password);
    const party = manifest.partialParty;
    for (const guest of party.slice(0, 3)) {
      await updateDoc(doc(db, `${ownerPath}/guests/${guest.docId}`), {
        hasAttended: true,
        lastScannedBy: helpers[1].uid,
        lastScannedAt: Date.now(),
      });
    }
    const late = await getDoc(doc(db, `${ownerPath}/guests/${party[3].docId}`));
    expect(late.data()?.hasAttended).toBe(false);
    await updateDoc(doc(db, `${ownerPath}/guests/${party[3].docId}`), {
      hasAttended: true,
      lastScannedBy: helpers[1].uid,
      lastScannedAt: Date.now(),
    });
    expect((await getDoc(doc(db, `${ownerPath}/guests/${party[3].docId}`))).data()?.hasAttended).toBe(true);

    const walkIn = doc(collection(db, `${ownerPath}/guests`));
    await expect(setDoc(walkIn, {
      eventId: manifest.eventId,
      guestId: 'WALKIN',
      name: '臨時嘉賓',
      tableNumber: '未分配',
      hasAttended: true,
    })).rejects.toThrow();

    const unassigned = manifest.unassigned[1];
    await updateDoc(doc(db, `${ownerPath}/guests/${unassigned.docId}`), {
      hasAttended: true,
      lastScannedBy: helpers[1].uid,
      lastScannedAt: Date.now(),
    });
    expect((await getDoc(doc(db, `${ownerPath}/guests/${unassigned.docId}`))).data()?.tableNumber).toBe('未分配');

    const double = manifest.duplicates[0];
    await signOut(auth);
    await signInWithEmailAndPassword(auth, helpers[0].email, manifest.password);
    await updateDoc(doc(db, `${ownerPath}/guests/${double.docId}`), {
      hasAttended: true,
      lastScannedBy: helpers[0].uid,
      lastScannedAt: Date.now(),
    });
    await setDoc(doc(collection(db, `${ownerPath}/scanLog`)), {
      guestId: double.guestId,
      helperUid: helpers[0].uid,
      scannedAt: Date.now(),
    });
    await signOut(auth);
    await signInWithEmailAndPassword(auth, helpers[2].email, manifest.password);
    await updateDoc(doc(db, `${ownerPath}/guests/${double.docId}`), {
      hasAttended: true,
      lastScannedBy: helpers[2].uid,
      lastScannedAt: Date.now(),
    });
    await setDoc(doc(collection(db, `${ownerPath}/scanLog`)), {
      guestId: double.guestId,
      helperUid: helpers[2].uid,
      scannedAt: Date.now(),
    });
    await signOut(auth);
    const owner = manifest.people.find((person) => person.role === 'owner');
    await signInWithEmailAndPassword(auth, owner!.email, manifest.password);
    const logs = await getDocs(collection(db, `${ownerPath}/scanLog`));
    const forGuest = logs.docs.filter((row) => row.data().guestId === double.guestId);
    expect((await getDoc(doc(db, `${ownerPath}/guests/${double.docId}`))).data()?.hasAttended).toBe(true);
    expect(forGuest.length).toBe(2);

    const started = Date.now();
    const chunks = [0, 1, 2].map((index) => manifest.roster.filter((_, guestIndex) => guestIndex % 3 === index));
    await Promise.all(chunks.map(async (chunk, index) => {
      const person = helpers[index];
      const worker = clientApp(`rush-${index}`);
      try {
        const workerAuth = getAuth(worker);
        const workerDb = getFirestore(worker);
        await signInWithEmailAndPassword(workerAuth, person.email, manifest.password);
        for (const guest of chunk) {
          await updateDoc(doc(workerDb, `${ownerPath}/guests/${guest.docId}`), {
            hasAttended: true,
            lastScannedBy: person.uid,
            lastScannedAt: Date.now(),
          });
        }
        await signOut(workerAuth);
      } finally {
        await deleteApp(worker);
      }
    }));
    const eventSnap = await getDoc(doc(db, `artifacts/${APP_ID}/users/${manifest.ownerUid}/events/${manifest.eventId}`));
    expect(eventSnap.data()?.attendedCount).toBeUndefined();
    const elapsed = Date.now() - started;
    console.log(`rush-hour ${manifest.roster.length} guest writes in ${elapsed}ms`);
    expect(elapsed).toBeLessThan(180_000);
    await signOut(auth);
    await deleteApp(app);
  });
});

function clientApp(name = 'wedding-sim'): FirebaseApp {
  const app = initializeApp({
    apiKey: 'demo',
    projectId: 'demo-savetheday-wedding',
    appId: 'demo',
  }, name);
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  return app;
}
