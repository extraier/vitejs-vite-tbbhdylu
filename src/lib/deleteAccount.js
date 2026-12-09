import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { DELETE_CONFIRM_TEXT } from './accountDeletionCopy';

export async function requestAccountDeletion(confirmText) {
  if (confirmText !== DELETE_CONFIRM_TEXT) {
    throw new Error('請輸入「刪除」確認。');
  }
  const call = httpsCallable(functions, 'deleteAccount');
  return call({ confirm: confirmText });
}
