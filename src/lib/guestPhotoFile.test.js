import { describe, expect, it } from 'vitest';
import { guestPhotoRejection, GUEST_PHOTO_MAX_BYTES } from './guestPhotoFile';

describe('guest photo file check', () => {
  it('accepts a jpeg under the cap', () => {
    expect(guestPhotoRejection({ name: 'a.jpg', type: 'image/jpeg', size: 1024 })).toBeNull();
    expect(guestPhotoRejection({ name: 'a.HEIC', type: '', size: 1024 })).toBeNull();
  });

  it('rejects the wrong type and an oversized file', () => {
    expect(guestPhotoRejection({ name: 'a.pdf', type: 'application/pdf', size: 10 })).toMatch(/JPEG/);
    expect(guestPhotoRejection({
      name: 'a.jpg',
      type: 'image/jpeg',
      size: GUEST_PHOTO_MAX_BYTES + 1,
    })).toMatch(/25 MB/);
  });
});
