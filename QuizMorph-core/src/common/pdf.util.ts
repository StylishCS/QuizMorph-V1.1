/**
 * Best-effort page count without a native PDF lib. Good enough for upload-time
 * validation and UI; the extractor returns the authoritative count during
 * processing and we persist that.
 */
export function quickPageCount(buffer: Buffer): number {
  const text = buffer.toString('latin1');

  // Prefer the linearization / Pages tree count when present.
  const counts = [...text.matchAll(/\/Count\s+(\d+)/g)].map((m) =>
    parseInt(m[1], 10),
  );
  if (counts.length) {
    const max = Math.max(...counts);
    if (max > 0) return max;
  }

  // Fallback: count page objects ("/Type /Page" but not "/Pages").
  const pageMatches = text.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  if (pageMatches?.length) return pageMatches.length;

  return 0;
}

export function looksLikePdf(buffer: Buffer): boolean {
  return buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}
