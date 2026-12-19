// Couple's invitation media: shrink photos on the phone, upload through
// the uploadInvitationMedia function, then save the whole set with
// saveInvitationContent. Guests only see what has been saved.
import { fitWithin } from './supplyItems';

export const MAX_STORY_PHOTOS = 9;
export const PHOTO_MAX_SIDE = 1600;
// Base64 grows a file by a third; the server allows 1.5 MB images and 6 MB audio.
const PHOTO_MAX_BASE64 = 1_900_000;
export const MUSIC_MAX_BYTES = 6_000_000;
const MUSIC_TYPES = /^audio\/(mpeg|mp3|mp4|x-m4a|aac)$/;

export const EMPTY_CONTENT = Object.freeze({
  coverUrl: null,
  story: { title: '', text: '', photos: [] },
  music: null,
});

/** Content as stored on the published invitation, with safe defaults. */
export function readContent(experience) {
  const story = experience?.story || {};
  return {
    coverUrl: experience?.theme?.coverUrl || null,
    story: {
      title: typeof story.title === 'string' ? story.title : '',
      text: typeof story.text === 'string' ? story.text : '',
      photos: Array.isArray(story.photos) ? story.photos.filter((u) => typeof u === 'string') : [],
    },
    music: experience?.music?.url ? { url: experience.music.url, title: experience.music.title || '' } : null,
  };
}

/** Shrink a picked photo to a JPEG (longest side 1,600 px) as base64. */
export async function photoToBase64(file) {
  if (!file || !String(file.type).startsWith('image/')) throw new Error('not-an-image');
  const bitmap = await createImageBitmap(file);
  const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1] || '';
    if (data.length <= PHOTO_MAX_BASE64) return data;
  }
  throw new Error('too-large');
}

/** Read an MP3 / M4A track as base64. */
export async function musicToBase64(file) {
  if (!file || !MUSIC_TYPES.test(String(file.type))) throw new Error('not-audio');
  if (file.size > MUSIC_MAX_BYTES) throw new Error('too-large');
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function call(name, data) {
  const [{ httpsCallable }, { functions }] = await Promise.all([import('firebase/functions'), import('./firebase')]);
  const res = await httpsCallable(functions, name)(data);
  return res.data;
}

export async function uploadInvitationMedia({ ownerUid, eventId, base64 }) {
  const res = await call('uploadInvitationMedia', { ownerUid, eventId, base64 });
  return res.url;
}

export async function saveInvitationContent({ ownerUid, eventId, content }) {
  const res = await call('saveInvitationContent', { ownerUid, eventId, content });
  return res.content;
}

/** Chinese message for an upload or save error. */
export function mediaErrorText(err) {
  const msg = String(err?.message || err || '');
  if (msg === 'not-an-image') return '呢個唔係相片檔，請揀 JPG、PNG 或者 HEIC 相。';
  if (msg === 'not-audio') return '音樂請用 MP3 或者 M4A 檔。';
  if (msg === 'too-large' || /too large/.test(msg)) return '檔案太大：相片會自動縮細，音樂要細過 6 MB。';
  if (/unsupported file type/.test(msg)) return '唔支援呢種檔案。';
  if (/custom invitation locked/.test(msg)) return '上載自己嘅相同音樂要先解鎖呢場婚禮。';
  return '上載唔到，請檢查網絡再試。';
}
