// Bucket a module id into a vendor chunk. App code returns
// undefined so Vite/Rollup keeps it on the normal graph.
//
// Firestore, Functions, and Storage must NOT share a chunk with
// Auth. The public landing page loads Auth only; a shared
// firebase-vendor chunk would make the browser download the
// unused SDKs as soon as Auth is imported.
export function vendorChunk(id) {
  if (!id || !id.includes('node_modules')) return undefined;
  const norm = id.replace(/\\/g, '/');
  if (norm.includes('/@firebase/firestore/') || norm.includes('/firebase/firestore/')) {
    return 'firebase-firestore';
  }
  if (norm.includes('/@firebase/functions/') || norm.includes('/firebase/functions/')) {
    return 'firebase-functions';
  }
  if (norm.includes('/@firebase/storage/') || norm.includes('/firebase/storage/')) {
    return 'firebase-storage';
  }
  if (norm.includes('/@firebase/auth/') || norm.includes('/firebase/auth/')) {
    return 'firebase-auth';
  }
  // Other @firebase/* packages stay with whoever imports them.
  // Putting them in one shared chunk would ship Firestore-only
  // code (webchannel, grpc) to the landing page via Auth.
  if (
    norm.includes('/react-dom/') ||
    norm.includes('/react/') ||
    norm.endsWith('/react-dom') ||
    norm.endsWith('/react')
  ) {
    return 'react-vendor';
  }
  return undefined;
}
