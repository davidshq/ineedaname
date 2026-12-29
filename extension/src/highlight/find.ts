/** Finds where the text of a highlight is on a page. No DOM, and no guessing: a wrong highlight is worse than none. */
import search from 'approx-string-match';
import { AROUND, type StoredSelector } from './selector';
import { isWordEdge, rawPlace, squeeze, type Squeezed } from './squeeze';

/** The share of characters that must be the same. Text that was not on the page scored 0.62 at most in the trial. */
export const MIN_SCORE = 0.8;
/** Shorter text must be the same, as chance matches are more likely. */
export const MIN_SIMILAR = 20;
/** Longer text must be the same, as the time to search for similar text grows with its length. */
export const MAX_SIMILAR = 5000;

export interface Place {
  start: number;
  end: number;
}

export type Found =
  | (Place & { state: 'same' | 'similar' })
  /** In several places, with nothing to tell which. */
  | { state: 'tie' }
  | { state: 'missing' };

/** A highlight as it is looked for. */
export interface Wanted {
  text: string;
  /** What was stored about its place, or null if nothing was. */
  around: { prefix: string; suffix: string; start: number } | null;
}

export function wanted(quote: string, selector: StoredSelector | null): Wanted {
  const text = squeeze(quote).text;
  if (!selector) return { text, around: null };
  const [{ prefix, suffix }, { start }] = selector;
  return { text, around: { prefix: squeeze(prefix).text, suffix: squeeze(suffix).text, start } };
}

/** What to store about a place, to find it again. */
export function selectorFor(page: Squeezed, { start, end }: Place, quote: string): StoredSelector {
  const between = (from: number, to: number) => {
    if (from >= to) return '';
    const place = rawPlace(page, from, to);
    return page.raw.slice(place.start, place.end).replace(/\s+/g, ' ');
  };
  return [
    { type: 'TextQuoteSelector', exact: quote, prefix: between(Math.max(0, start - AROUND), start), suffix: between(end, Math.min(page.text.length, end + AROUND)) },
    { type: 'TextPositionSelector', start, end },
  ];
}

/** Every index at which the text has this part. */
function indexesOf(text: string, part: string): number[] {
  const found: number[] = [];
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + 1)) found.push(i);
  return found;
}

const mostErrors = (text: string) => Math.floor(text.length * (1 - MIN_SCORE) + 1e-9);

/** The places with the fewest differences, if those are few enough. Of places that overlap, the first. */
function similarPlaces(page: Squeezed, text: string): Place[] {
  const found: Place[] = [];
  const matches = search(page.text, text, mostErrors(text)).sort((a, b) => a.start - b.start);
  for (const { start, end } of matches) if (start >= (found.at(-1)?.end ?? 0)) found.push({ start, end });
  return found;
}

/**
 * The same, but only where both sides are as they were stored. An entry in a list can be more like its neighbor than
 * like itself after an edit, and when it is gone, its neighbors still have the right text on one side.
 */
function similarBetween(page: Squeezed, text: string, { prefix, suffix }: { prefix: string; suffix: string }): Place[] {
  const most = mostErrors(text);
  // Nothing was stored on a side that had no text: the page started or ended there.
  const starts = prefix ? indexesOf(page.text, prefix).map((i) => i + prefix.length) : [0];
  const ends = suffix ? indexesOf(page.text, suffix) : [page.text.length];
  const found: (Place & { errors: number })[] = [];
  for (const start of starts) {
    for (const end of ends) {
      if (Math.abs(end - start - text.length) > most) continue;
      const [best] = search(page.text.slice(start, end), text, most);
      if (best) found.push({ start, end, errors: best.errors });
    }
  }
  const fewest = Math.min(...found.map((f) => f.errors));
  return found.filter((f) => f.errors === fewest);
}

/** On how many sides the text around a place is what was stored. If that was nothing, the page has to start or end there. */
function sidesThatFit(page: Squeezed, { start, end }: Place, { prefix, suffix }: { prefix: string; suffix: string }): number {
  const before = prefix ? page.text.endsWith(prefix, start) : start === 0;
  const after = suffix ? page.text.startsWith(suffix, end) : end === page.text.length;
  return Number(before) + Number(after);
}

/** The one place to take, or null if nothing tells which. */
function choose(page: Squeezed, places: Place[], around: Wanted['around']): Place | null {
  const [only] = places;
  if (only && places.length === 1) return only;
  if (!around) return null;
  const fits = places.map((place) => ({ place, sides: sidesThatFit(page, place, around), away: Math.abs(place.start - around.start) }));
  fits.sort((a, b) => b.sides - a.sides || a.away - b.away);
  return fits[0]?.place ?? null;
}

/** Looks for the same text, and if asked also for similar text. */
export function find(page: Squeezed, { text, around }: Wanted, orSimilar: boolean): Found {
  if (!text) return { state: 'missing' };
  let places: Place[] = indexesOf(page.text, text).map((start) => ({ start, end: start + text.length }));
  if (!around) {
    // Without spaces, "art" is also in "start". Whole words come first, and short text must be whole words.
    const whole = places.filter((p) => isWordEdge(page, p.start) && isWordEdge(page, p.end));
    if (whole.length || text.length < MIN_SIMILAR) places = whole;
  } else if (text.length < MIN_SIMILAR) {
    // Once its passage is gone, short text is easily found by chance.
    places = places.filter((p) => sidesThatFit(page, p, around) > 0);
  }
  let state: 'same' | 'similar' = 'same';
  if (!places.length && orSimilar && text.length >= MIN_SIMILAR && text.length <= MAX_SIMILAR) {
    state = 'similar';
    places = around ? similarBetween(page, text, around) : similarPlaces(page, text);
  }
  if (!places.length) return { state: 'missing' };
  const place = choose(page, places, around);
  return place ? { state, ...place } : { state: 'tie' };
}
