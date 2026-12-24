import { words } from './search';

/** A short piece of text around the first searched word. */
export function snippet(text: string, query: string, length = 160): string {
  const flat = text.replace(/\s+/g, ' ');
  const lower = flat.toLowerCase();
  const hits = words(query).map((w) => lower.indexOf(w)).filter((i) => i >= 0);
  const near = hits.length ? Math.max(0, Math.min(...hits) - 40) : 0;
  // Begin at a word, but never after the match.
  const start = near === 0 ? 0 : Math.min(flat.indexOf(' ', near) + 1 || near, Math.min(...hits));
  const cut = flat.slice(start, start + length);
  return `${start > 0 ? '...' : ''}${cut}${start + length < flat.length ? '...' : ''}`;
}
