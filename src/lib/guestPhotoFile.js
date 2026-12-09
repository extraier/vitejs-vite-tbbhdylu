/** Matches api/photo-upload.js MAX_FORWARD_BYTES. */
export const GUEST_PHOTO_MAX_BYTES = 25 * 1024 * 1024;

const ACCEPTED_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const ACCEPTED_EXT = /\.(jpe?g|png|webp|heic|heif)$/i;

/**
 * @returns {string | null} a message to show the guest, or null when the file can upload.
 */
export function guestPhotoRejection(file) {
  if (!file) return null;
  const type = String(file.type || '').toLowerCase();
  const name = String(file.name || '');
  const typeOk = ACCEPTED_TYPES.has(type);
  const extOk = ACCEPTED_EXT.test(name);
  if (!typeOk && !extOk) {
    return '只接受 JPEG、PNG、WebP 或 HEIC 相片';
  }
  if (typeof file.size === 'number' && file.size > GUEST_PHOTO_MAX_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return `相片不能超過 25 MB（你揀咗 ${mb} MB）`;
  }
  return null;
}
