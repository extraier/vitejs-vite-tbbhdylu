import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

// Calls getMyVendorStats (functions/src/vendorStats.ts). Counts only —
// the server never returns couple identities.
export async function fetchMyVendorStats({ refresh = false } = {}) {
  const call = httpsCallable(functions, 'getMyVendorStats');
  const res = await call({ refresh });
  return res.data;
}
