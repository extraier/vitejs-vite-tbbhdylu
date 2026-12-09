// Views a vendor may already be on when the vendor claim is first
// observed, or when the ID token refreshes. Token refresh replaces the
// user object; that must not bounce them back to the dashboard.

const VIEWS_TO_KEEP = ['vendor-onboarding', 'vendor-profile'];

// Pending and suspended vendors do not get the working dashboard.
// Anything else (approved, active, or a doc that has no status yet)
// keeps the existing route.
export function vendorGateView(status) {
  if (status === 'pending') return 'vendor-pending';
  if (status === 'suspended' || status === 'deactivated') return 'vendor-suspended';
  return null;
}

export function nextVendorView({ isVendor, alreadyRouted, currentView, vendorStatus }) {
  if (!isVendor) {
    return { role: null, view: currentView, routed: false };
  }
  if (alreadyRouted) {
    return { role: 'vendor', view: currentView, routed: true };
  }
  const gate = vendorGateView(vendorStatus);
  if (gate) {
    return { role: 'vendor', view: gate, routed: true };
  }
  const keep = VIEWS_TO_KEEP.includes(currentView);
  return {
    role: 'vendor',
    view: keep ? currentView : 'vendor-dashboard',
    routed: true,
  };
}
