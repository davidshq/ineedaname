/** Trims and collapses spaces. */
export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** Trimmed tags without blanks or repeats (ignoring letter case; the first spelling wins). */
export function cleanTags(raw: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const tag = cleanName(r);
    const id = tag.toLowerCase();
    if (!tag || seen.has(id)) continue;
    seen.add(id);
    out.push(tag);
  }
  return out;
}
