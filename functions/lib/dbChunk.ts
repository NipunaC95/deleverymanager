/**
 * Splits an array into chunks so `IN (...)` queries stay below Cloudflare D1's
 * 100 bound-parameter limit.
 */
export function chunkArray<T>(items: T[], chunkSize = 90): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}
