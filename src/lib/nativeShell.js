import { Capacitor } from '@capacitor/core';

/** True only inside the Capacitor Android app. The website stays false. */
export function isAndroidApp() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export const ANDROID_CAMERA_RATIONALE = '接待處需要使用鏡頭掃描賓客嘅 QR code，先可以幫佢哋簽到。';
