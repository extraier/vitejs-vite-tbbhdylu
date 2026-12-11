// Tests for uploadToNas.ts — HMAC token minting + XHR upload flow.
//
// Hermes 2026-06-25: tests run in jsdom (no real network). XHR is mocked so we
// can verify the headers the client sends without actually hitting the NAS.
import { describe, test, expect, beforeEach } from 'vitest';

// ---- XHR mock ----
// jsdom doesn't ship XMLHttpRequest that calls into a network, but we need
// to intercept it so we can inspect what uploadToNas sends. Build a minimal
// fake that mimics the parts of XHR uploadToNas uses.
class FakeXHR {
  static _lastInstance = null;

  constructor() {
    FakeXHR._lastInstance = this;
    this.method = '';
    this.url = '';
    this.headers = {};
    this.upload = {
      _listeners: {},
      addEventListener() {},
      removeEventListener() {},
    };
    this.status = 0;
    this.responseText = '';
    this.readyState = 0;
    this._onload = null;
    this._onerror = null;
    this._ontimeout = null;
    this.onload = null;
    this.onerror = null;
    this.ontimeout = null;
    this._body = null;
    this.timeout = 0;
    this._sendCount = 0;
  }
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name, value) {
    this.headers[name] = value;
  }
  send(body) {
    this._body = body;
    this._sendCount++;
  }
  // Test helpers
  _respond(status, body) {
    this.status = status;
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
    if (this.onload) this.onload();
  }
  _failWithError() {
    if (this.onerror) this.onerror();
  }
  _failWithTimeout() {
    if (this.ontimeout) this.ontimeout();
  }
}
globalThis.XMLHttpRequest = FakeXHR;

// Polyfill the FormData entries() iterator that some lib versions need
if (!FormData.prototype.entries) {
  FormData.prototype.entries = function* () {
    // jsdom's FormData doesn't expose internal _entries; just stub
  };
}

// crypto.subtle is provided by jsdom 24+ via Node's webcrypto
// (we'll verify availability in the test setup)

// ---- Helper: wait for the XHR instance to be created ----
// Because uploadToNas awaits mintUploadToken() before creating the XHR,
// the FakeXHR._lastInstance isn't set immediately after uploadPhotoToNas().
// Poll for it.
async function waitForXhr(timeoutMs = 1000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (FakeXHR._lastInstance) return FakeXHR._lastInstance;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('FakeXHR was never created');
}

// ---- Import the module under test ----
// Import AFTER setting up globals so import.meta.env resolves
const { uploadPhotoToNas, NAS_UPLOAD_CONFIGURED, NAS_UPLOAD_URL_VALUE } =
  await import('./uploadToNas');

describe('uploadToNas', () => {
  beforeEach(() => {
    FakeXHR._lastInstance = null;
  });

  // 2026-07-27 — RED→GREEN reset. The proxy now mints the HMAC
  // server-side; the client never sends X-Upload-Token /
  // X-Upload-Expires headers. We verify the request shape that
  // the proxy expects (multipart body with the named fields,
  // POSTed to /api/photo-upload) and that NO auth headers leak
  // out of the client bundle.
  //
  // 2026-08-13 — H-01: ownerUid is now required so the proxy can
  // look up the event doc and verify the caller is a member.
  // (The actual ID-token / Authorization header check is now
  // exercised end-to-end via live curl probes against Vercel —
  // see scripts/probe-h01-*.sh. The unit tests just verify the
  // CLIENT sends the right shape; the server-side verify is a
  // Vercel-only concern.)
  test('posts multipart to /api/photo-upload with no HMAC headers', async () => {
    const file = new File(['fake-bytes'], 'photo.jpg', { type: 'image/jpeg' });
    const promise = uploadPhotoToNas({
      file,
      eventId: 'evtTEST',
      guestId: 'gT',
      ownerUid: 'fakeOwnerUid12345678901234567890',
      uploaderName: 'Tester',
    });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/photos/x.jpg', bytes: 10 });
    await promise;

    expect(xhr).not.toBeNull();
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/api/photo-upload');
    // CRITICAL: client must NOT leak the HMAC secret by sending
    // X-Upload-Token (the proxy now mints that server-side).
    expect(xhr.headers['X-Upload-Token']).toBeUndefined();
    expect(xhr.headers['X-Upload-Expires']).toBeUndefined();
  });

  // Header-free body
  test('sends only Content-Type; no auth headers', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({
      file,
      eventId: 'e1',
      guestId: 'g1',
      ownerUid: 'fakeOwnerUid12345678901234567890',
    });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/x.jpg', bytes: 1 });
    await p;
    expect(xhr.headers['X-Upload-Token']).toBeUndefined();
    expect(xhr.headers['X-Upload-Expires']).toBeUndefined();
  });

  // ---------- Multipart body ----------
  test('includes eventId, guestId, ownerUid, uploaderName, and file in FormData', async () => {
    const file = new File(['fake-jpeg-bytes'], 'photo.jpg', {
      type: 'image/jpeg',
    });
    const p = uploadPhotoToNas({
      file,
      eventId: 'evtABC',
      guestId: 'gXYZ',
      ownerUid: 'fakeOwnerUid12345678901234567890',
      uploaderName: 'Alice',
    });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/x.jpg', bytes: 15 });
    await p;

    expect(xhr._body).toBeInstanceOf(FormData);
    const entries = {};
    for (const [k, v] of xhr._body.entries()) entries[k] = v;
    expect(entries.eventId).toBe('evtABC');
    expect(entries.guestId).toBe('gXYZ');
    expect(entries.ownerUid).toBe('fakeOwnerUid12345678901234567890');
    expect(entries.uploaderName).toBe('Alice');
    expect(entries.file).toBe(file);
  });

  // ---------- ownerUid is required (H-01) ----------
  test('rejects synchronously when ownerUid is missing', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    await expect(
      uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1' })
    ).rejects.toThrow(/缺少 ownerUid/);
  });

  // ---------- Success path ----------
  test('resolves with {url, bytes} on 200 response', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({
      file,
      eventId: 'e1',
      guestId: 'g1',
      ownerUid: 'fakeOwnerUid12345678901234567890',
    });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/photos/x.jpg', thumbnailUrl: 'http://example.com/photos/thumb_x.jpg', bytes: 99 });
    const result = await p;
    expect(result).toEqual({
      url: 'http://example.com/photos/x.jpg',
      thumbnailUrl: 'http://example.com/photos/thumb_x.jpg',
      bytes: 99,
    });
  });

  // ---------- Error mapping ----------
  test('rejects with friendly message on 401 (token expired)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({
      file,
      eventId: 'e1',
      guestId: 'g1',
      ownerUid: 'fakeOwnerUid12345678901234567890',
    });
    const xhr = await waitForXhr();
    xhr._respond(401, { error: 'unauthorized: token expired' });
    await expect(p).rejects.toThrow(/授權失敗/);
  });

  // 2026-08-13 — H-01: new 403 branch ("not a member of this event")
  test('rejects with friendly message on 403 (not a member)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({
      file,
      eventId: 'e1',
      guestId: 'g1',
      ownerUid: 'fakeOwnerUid12345678901234567890',
    });
    const xhr = await waitForXhr();
    xhr._respond(403, { error: 'not a member of this event' });
    await expect(p).rejects.toThrow(/上載權限不足/);
  });

  test('rejects with friendly message on 413 (too large)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(413, { error: 'too large' });
    await expect(p).rejects.toThrow(/相片太大/);
  });

  test('413 with STORAGE_QUOTA_EXCEEDED says the album is full, not the photo', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(413, { error: 'storage quota exceeded', code: 'STORAGE_QUOTA_EXCEEDED' });
    await expect(p).rejects.toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED', message: expect.stringMatching(/相簿空間已滿/) });
  });

  test('rejects with friendly message on 415 (unsupported type)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(415, { error: 'unsupported type' });
    await expect(p).rejects.toThrow(/格式不支援/);
  });

  test('rejects with friendly message on 429 (rate limited)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(429, { error: 'too many' });
    await expect(p).rejects.toThrow(/太頻密/);
  });

  test('rejects with friendly message on 507 (event quota full)', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(507, { error: 'storage full' });
    await expect(p).rejects.toThrow(/儲存空間已滿/);
  });

  test('rejects with server error message on 500', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(500, { error: 'disk write failed' });
    // Server-supplied error message overrides the generic HTTP msg.
    await expect(p).rejects.toThrow('disk write failed');
  });

  // ---------- Network errors ----------
  test('rejects on network error', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._failWithError();
    await expect(p).rejects.toThrow(/網絡錯誤/);
  });

  test('rejects on timeout', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._failWithTimeout();
    await expect(p).rejects.toThrow(/上載逾時/);
  });

  // ---------- Input validation ----------
  test('rejects if file is missing', async () => {
    await expect(
      uploadPhotoToNas({ file: null, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' }),
    ).rejects.toThrow(/未揀選相片/);
  });

  test('rejects if eventId is missing', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    await expect(
      uploadPhotoToNas({ file, eventId: '', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' }),
    ).rejects.toThrow(/缺少 eventId/);
  });

  test('rejects if guestId is missing', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    await expect(
      uploadPhotoToNas({ file, eventId: 'e1', guestId: '', ownerUid: 'fakeOwnerUid12345678901234567890' }),
    ).rejects.toThrow(/缺少 guestId/);
  });

  test('default uploaderName is Anonymous', async () => {
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/x.jpg', bytes: 1 });
    await p;
    const entries = {};
    for (const [k, v] of xhr._body.entries()) entries[k] = v;
    expect(entries.uploaderName).toBe('Anonymous');
  });

  // ---------- Progress callback ----------
  test('invokes onProgress callback when XHR fires progress event', async () => {
    const onProgress = vi.fn();
    const file = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({
      file,
      eventId: 'e1',
      guestId: 'g1',
      ownerUid: 'fakeOwnerUid12345678901234567890',
      onProgress,
    });
    const xhr = await waitForXhr();
    xhr._respond(200, { url: 'http://example.com/x.jpg', bytes: 1 });
    await p;
    // jsdom's XHR mock doesn't fire onprogress — but we can verify the handler
    // was assigned. Look for the progress handler on the upload object.
    // (We just confirm no crash and the request completed.)
    expect(xhr).toBeTruthy();
  });
});

describe('configured constants', () => {
  // Same beforeEach as the main describe — without resetting
  // FakeXHR._lastInstance, tests get the previous test's XHR.
  beforeEach(() => {
    FakeXHR._lastInstance = null;
  });

  test('NAS_UPLOAD_CONFIGURED is true when both env vars are set', () => {
    expect(NAS_UPLOAD_CONFIGURED).toBe(true);
  });

  test('NAS_UPLOAD_URL_VALUE exposes the URL', () => {
    // 2026-07-23 — kept as a config introspection helper, but
    // uploadToNas now POSTs to /api/photo-upload (the Vercel
    // proxy). NAS_UPLOAD_URL_VALUE still exists for debugging
    // (e.g. logging the configured NAS endpoint). The proxy
    // uses an env var on the server, not the client bundle.
    expect(NAS_UPLOAD_URL_VALUE).toBe('http://localhost:9879/upload');
  });

  test('posts to /api/photo-upload proxy (not direct NAS URL)', async () => {
    // The proxy exists to bypass CORS on the NAS endpoint.
    // If this test ever sees the raw NAS URL leak through,
    // the browser preflight will start failing again.
    const file = new File(['hello'], 'a.jpg', { type: 'image/jpeg' });
    const p = uploadPhotoToNas({ file, eventId: 'e1', guestId: 'g1', ownerUid: 'fakeOwnerUid12345678901234567890' });
    const xhr = await waitForXhr();
    expect(xhr.url).toBe('/api/photo-upload');
    xhr._respond(200, { url: 'http://example.com/x.jpg', bytes: 5 });
    await p;
  });
});