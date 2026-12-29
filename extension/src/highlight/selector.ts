/**
 * Where a highlight is on its page, as W3C selectors: the text with some of what is around it, and its place in the
 * squeezed text of the page (squeeze.ts). The place only decides between equal passages.
 */
export type StoredSelector = [
  { type: 'TextQuoteSelector'; exact: string; prefix: string; suffix: string },
  { type: 'TextPositionSelector'; start: number; end: number },
];

/** How many characters are kept on each side. */
export const AROUND = 32;

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null;
const isPlace = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** False for the layouts of other tools, such as Memex's. */
export function isSelector(v: unknown): v is StoredSelector {
  if (!Array.isArray(v) || v.length !== 2) return false;
  const [quote, place] = v as unknown[];
  return (
    isRow(quote) && quote.type === 'TextQuoteSelector' &&
    typeof quote.exact === 'string' && typeof quote.prefix === 'string' && typeof quote.suffix === 'string' &&
    isRow(place) && place.type === 'TextPositionSelector' && isPlace(place.start) && isPlace(place.end)
  );
}
