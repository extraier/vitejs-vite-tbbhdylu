import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth } from './firebaseAuth';

/**
 * Google blocks OAuth popups inside the Android WebView. This uses the
 * native account picker and then signs the same user into Firebase JS.
 * Email and password sign-in stays on the existing web form.
 *
 * The Android app io.savetheday.app still has to be registered in
 * Firebase project savetheday-2377a with the debug SHA-1 before this
 * succeeds. That registration was not done from this machine.
 */
export async function signInWithGoogleNative() {
  const result = await FirebaseAuthentication.signInWithGoogle();
  const idToken = result?.credential?.idToken;
  if (!idToken) {
    throw new Error('Google 登入未有返回憑證');
  }
  await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}
