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
