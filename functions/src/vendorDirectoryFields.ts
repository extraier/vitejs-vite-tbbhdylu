/**
 * Fields copied onto the public /vendors/{uid} doc when a seeded
 * profile is claimed. Email, phone, plan, admin notes, and referral
 * codes stay behind. Firestore rules cannot hide fields on a public read.
 */
export const PUBLIC_VENDOR_DIRECTORY_FIELDS = [
  'name',
  'category',
  'subcategory',
  'description',
  'priceMin',
  'priceMax',
  'currency',
  'openEnded',
  'price',
  'tags',
  'serviceArea',
  'serviceAreaCity',
  'serviceAreaDistrict',
  'yearsInBusiness',
  'portfolio',
  'portfolioCount',
  'rating',
  'featured',
  'popularity',
  'status',
] as const;

export function publicVendorDirectoryFields(
  data: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!data) return out;
  for (const key of PUBLIC_VENDOR_DIRECTORY_FIELDS) {
    if (data[key] !== undefined) out[key] = data[key];
  }
  return out;
}
