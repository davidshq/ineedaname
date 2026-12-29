/**
 * Text without what often differs between two copies of it: spaces, invisible characters, and the style of quotes and
 * dashes. Each character remembers where it came from, so that a place in the squeezed text can be found in the page.
 */
export interface Squeezed {
  raw: string;
  text: string;
  /** For each character of `text`, the index in `raw` of the one it came from. */
  at: Uint32Array;
}

const STYLED = new Map(
  Object.entries({ "'": '\u2018\u2019\u201a\u201b\u2032\u00b4`', '"': '\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb', '-': '\u2010\u2011\u2012\u2013\u2014\u2015\u2212' })
    .flatMap(([plain, styled]) => [...styled].map((c) => [c, plain] as const)),
);
// Spaces, the soft hyphen, zero-width characters and direction marks, and the byte order mark.
const IGNORED = /[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;

function plain(character: string): string {
  if (character > ' ' && character < '\u007f' && character !== '`') return character;
  // Taken apart, so that a letter with an accent is the same whether it was stored as one character or as two.
  return (STYLED.get(character) ?? character.normalize('NFKD')).replace(IGNORED, '');
}

export function squeeze(raw: string): Squeezed {
  const parts: string[] = [];
  const at: number[] = [];
  let index = 0;
  for (const character of raw) {
    const kept = plain(character);
    if (kept) parts.push(kept);
    for (let i = 0; i < kept.length; i++) at.push(index);
    index += character.length;
  }
  return { raw, text: parts.join(''), at: Uint32Array.from(at) };
}

/** Where in `raw` a stretch of the squeezed text starts and ends. */
export function rawPlace({ raw, at }: Squeezed, start: number, end: number): { start: number; end: number } {
  const last = at[end - 1] ?? 0;
  return { start: at[start] ?? raw.length, end: last + (String.fromCodePoint(raw.codePointAt(last) ?? 0).length) };
}

const WORD = /[\p{L}\p{N}\p{M}]/u;

/** Whether a word can start or end at this index, going by the spaces in `raw`. */
export function isWordEdge({ raw, text, at }: Squeezed, index: number): boolean {
  const [before, after] = [at[index - 1], at[index]];
  if (before === undefined || after === undefined) return true;
  return !WORD.test(text.charAt(index - 1)) || !WORD.test(text.charAt(index)) || /\s/.test(raw.slice(before, after));
}
