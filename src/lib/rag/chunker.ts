export function chunkText(
  text: string,
  chunkSize = 800,
  overlap = 100
): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length === 0) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    const end = Math.min(start + chunkSize, cleaned.length);
    let slice = cleaned.slice(start, end);

    if (end < cleaned.length) {
      const lastDot = slice.lastIndexOf(". ");
      const lastSpace = slice.lastIndexOf(" ");
      const cut =
        lastDot > chunkSize * 0.6
          ? lastDot + 1
          : lastSpace > chunkSize * 0.6
          ? lastSpace
          : chunkSize;
      slice = slice.slice(0, cut).trim();
    }

    if (slice.length > 0) chunks.push(slice);
    if (end >= cleaned.length) break;
    start += Math.max(1, slice.length - overlap);
  }
  return chunks;
}
