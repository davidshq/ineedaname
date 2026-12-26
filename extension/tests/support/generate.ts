/** Made-up libraries for tests. Never use anything from imports/ here. */
import { formatStamp } from '../../src/store/hlc';
import { DEFAULT_SETTINGS, type AnnotationRecord, type PageRecord, type Snapshot } from '../../src/store/types';
import { blankPageDetails } from '../../src/store/upgrade';
import { normalizeUrl } from '../../src/url/normalize';

const WORDS =
  'amber basin cedar delta ember fable garden harbor island jasper kettle lantern meadow nectar orchard pebble quartz river saddle timber umbra valley willow yarrow zephyr'.split(' ');
const STAMP = formatStamp(1_700_000_000_000, 0, 'generated');

export function makeLibrary(pageCount: number, annotationCount = 0, seed = 1): Snapshot {
  let state = seed;
  const random = (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
  const text = (count: number) => Array.from({ length: count }, () => WORDS[random(WORDS.length)] ?? '').join(' ');

  const pages: PageRecord[] = Array.from({ length: pageCount }, (_, i) => {
    const url = `https://site${i % 997}.example/${text(2).replaceAll(' ', '-')}/${i}`;
    return {
      key: normalizeUrl(url) ?? url,
      url,
      title: `${text(6)} ${i}`,
      description: i % 20 === 0 ? text(20) : '',
      tags: Array.from({ length: i % 4 }, () => `tag-${random(4400)}`).filter((t, n, all) => all.indexOf(t) === n),
      collections: i % 30 === 0 ? [`c${i % 9}`] : [],
      private: i % 4 === 0,
      inbox: i % 500 === 0 ? 1 : 0,
      savedAt: i % 600 === 1 ? null : 1_200_000_000_000 + i * 8_000_000,
      ...blankPageDetails(),
      ...(i % 25 === 0 ? { authors: [`Author ${i}`], publication: `Paper ${i % 40}`, publishedAt: 1_100_000_000_000 + i } : {}),
      stamps: {
        url: STAMP, title: STAMP, description: STAMP, tags: STAMP, collections: STAMP, private: STAMP, inbox: STAMP, savedAt: STAMP,
        collectionDates: STAMP, authors: STAMP, publication: STAMP, publishedAt: STAMP, accessedAt: STAMP, previewUrl: STAMP,
      },
      deleted: null,
    };
  });
  const annotations: AnnotationRecord[] = Array.from({ length: annotationCount }, (_, i) => {
    const page = pages[Math.floor((i / 8) % Math.max(1, pageCount))];
    const quote = `${text(45)} quote${i}`;
    return {
      id: `a${i}`,
      pageKey: page?.key ?? '',
      quote,
      note: i % 25 === 0 ? text(12) : '',
      color: 'default',
      createdAt: 1_600_000_000_000 + i,
      updatedAt: 1_600_000_000_000 + i,
      selector: { quote, descriptor: { strategy: 'hyp-anchoring', content: [{ type: 'TextPositionSelector', start: i, end: i + 300 }] } },
      source: 'generated',
      original: i % 2 === 0 ? { quote: `<p>${quote}</p>` } : null,
      collections: [],
      stamps: {
        pageKey: STAMP, quote: STAMP, note: STAMP, color: STAMP, createdAt: STAMP, updatedAt: STAMP, selector: STAMP, source: STAMP, original: STAMP, collections: STAMP,
      },
      deleted: null,
    };
  });
  const collections = Array.from({ length: 9 }, (_, i) => ({
    id: `c${i}`, name: `Collection ${i}`, parent: null, stamps: { name: STAMP, parent: STAMP }, deleted: null,
  }));
  return { pages, annotations, collections, settings: DEFAULT_SETTINGS };
}

/**
 * The shape of the highlights from Diigo: [share of them, size at that point], from the smallest to the largest.
 * Measured by the length of things only. The figures are also in design.md of import-diigo-highlights.
 */
type Curve = readonly (readonly [number, number])[];
const PER_PAGE: Curve = [[0, 1], [0.278, 2], [0.429, 3], [0.533, 4], [0.608, 5], [0.75, 8], [0.85, 12], [0.9, 16], [0.95, 23], [0.98, 37], [0.99, 50], [0.999, 120], [0.9999, 337], [1, 545]];
const TEXT_LENGTH: Curve = [[0, 5], [0.05, 44], [0.1, 71], [0.25, 130], [0.5, 223], [0.75, 348], [0.85, 436], [0.9, 505], [0.95, 626], [0.99, 938], [0.999, 1548], [0.9999, 2946], [1, 42_572]];
const MARKUP_LENGTH: Curve = [[0, 7], [0.1, 17], [0.25, 44], [0.5, 105], [0.75, 235], [0.85, 373], [0.9, 511], [0.95, 796], [0.98, 1356], [0.99, 2014], [0.995, 3017], [0.999, 6923], [0.9999, 22_072], [1, 65_379]];

function sizeAt(curve: Curve, share: number): number {
  let [from, low] = [0, 1];
  for (const [to, high] of curve) {
    // Between two points it grows by a ratio, as a straight line would make too many large ones.
    if (share <= to) return Math.floor(to === from ? high : low * (high / low) ** ((share - from) / (to - from)));
    [from, low] = [to, high];
  }
  return low;
}

/** A library of the size and shape it will have with the highlights from Diigo: 60,000 pages and about 264,000 highlights, 2% more than the real one. */
export function makeFullLibrary(): Snapshot {
  const data = makeLibrary(60_000, 13_500);
  // Mulberry32: long texts need better random numbers than the few words above.
  let state = 1;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const pick = <T>(from: readonly T[], share: number, otherwise: T) => from[Math.floor(share * from.length)] ?? otherwise;

  // Many different words, a few of them very common, so that the text compresses about as well as real text.
  const syllables = 'ba ce di fo gu la me ni ro su ta ve wi xo zu en ar st il ou'.split(' ');
  const words = Array.from({ length: 40_000 }, () => Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(syllables, random(), 'ba')).join(''));
  const pool = Array.from({ length: 1_000_000 }, () => pick(words, random() ** 4, 'ba')).join(' ');
  const cut = (length: number) => {
    const start = Math.floor(random() * (pool.length - length));
    // No space at either end, as these would be trimmed on import.
    return pool.slice(start, start + length).replace(/^ | $/g, 'a');
  };

  const stamps: AnnotationRecord['stamps'] = {
    pageKey: STAMP, quote: STAMP, note: STAMP, color: STAMP, createdAt: STAMP, updatedAt: STAMP, selector: STAMP, source: STAMP, original: STAMP, collections: STAMP,
  };
  let n = 0;
  const pages = data.pages.slice(-36_764);
  for (const [i, page] of pages.entries()) {
    // Every part of the curve once, in a mixed order, so that the total does not depend on luck. 7919 is a prime.
    for (let left = sizeAt(PER_PAGE, (((i * 7919) % pages.length) + 0.5) / pages.length); left > 0; left--, n++) {
      const plain = cut(sizeAt(TEXT_LENGTH, random()));
      // A curly quote makes the browser keep the whole text at two bytes a character.
      const quote = random() < 0.29 ? `${plain.slice(0, -1)}\u2019` : plain;
      const markup = sizeAt(MARKUP_LENGTH, random());
      const createdAt = random() < 0.01 ? null : 1_260_000_000_000 + n * 1_800_000;
      const noted = n % 800 === 0;
      data.annotations.push({
        id: `diigo:${n.toString(16).padStart(8, '0')}${Array.from({ length: 7 }, () => Math.floor(random() * 4_294_967_296).toString(16).padStart(8, '0')).join('')}`,
        pageKey: page.key,
        quote,
        note: noted ? cut(60) : '',
        color: null,
        createdAt,
        updatedAt: noted ? createdAt : null,
        selector: null,
        source: 'diigo',
        original: random() < 0.64 ? { quote: markup < 17 ? `<p>${quote}</p>` : `<p title="${cut(markup - 16)}">${quote}</p>` } : null,
        collections: [],
        stamps,
        deleted: null,
      });
    }
  }
  return data;
}
