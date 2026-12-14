/**
 * Barcode of an article: the barcode prefix at creation time plus the
 * zero-padded id, e.g. "IT-00042". Kept free of imports: the seed script
 * bundles it.
 */
export function articleCode(prefix: string, id: number) {
  return `${prefix}${String(id).padStart(5, "0")}`;
}
