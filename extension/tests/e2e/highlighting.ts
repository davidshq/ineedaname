/** What the tests of highlights and of moved pages share. */
import type { BrowserContext, Page } from '@playwright/test';
import type { AnnotationRecord, Snapshot } from '../../src/store/types';
import { normalizeUrl } from '../../src/url/normalize';
import { makeLibrary } from '../support/generate';
import { open } from './fixtures';

export const PAGE = 'https://example.com/article';

export async function visit(context: BrowserContext, address = PAGE): Promise<Page> {
  const site = await context.newPage();
  await site.goto(address);
  return site;
}

/** The text of what is drawn, in the order of the page. */
export const drawn = (site: Page) => site.evaluate(() => {
  const ranges = [...(CSS.highlights.get('ineedaname') ?? [])] as Range[];
  return ranges.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b)).map((r) => r.toString());
});

/** Selects an element's text with the mouse, as a user would. */
export const select = (site: Page, selector: string) => site.locator(selector).click({ clickCount: 3 });
export const highlight = async (site: Page, selector: string) => {
  await select(site, selector);
  await site.getByRole('button', { name: 'Highlight', exact: true }).click();
};

interface Seed { quote: string; note?: string; selector?: unknown; url?: string }
/** A library with highlights as an import leaves them. */
export function seeded(...seeds: Seed[]): Snapshot {
  const data = makeLibrary(1, 1);
  const [page] = data.pages;
  const [annotation] = data.annotations;
  if (!page || !annotation) throw new Error('empty');
  const addresses = [...new Set(seeds.map((s) => s.url ?? PAGE))];
  data.pages = addresses.map((url) => ({ ...page, url, key: normalizeUrl(url) ?? '', title: 'Harbour', inbox: 0 }));
  data.annotations = seeds.map(({ quote, note = '', selector = null, url = PAGE }, i): AnnotationRecord => ({
    ...annotation, id: `diigo:${i}`, pageKey: normalizeUrl(url) ?? '', quote, note, selector, original: { place: i }, createdAt: null, updatedAt: null, source: 'diigo',
  }));
  return data;
}

/** The stored highlights of the page, read in an extension page. */
export async function stored(context: BrowserContext): Promise<AnnotationRecord[]> {
  const page = await open(context, 'offscreen.html');
  try {
    return await page.evaluate(async () => {
      const request = indexedDB.open('library');
      const db = await new Promise<IDBDatabase>((done, fail) => { request.onsuccess = () => done(request.result); request.onerror = fail; });
      const all = db.transaction('annotations').objectStore('annotations').getAll();
      await new Promise((done) => { all.onsuccess = done; });
      db.close();
      return all.result as AnnotationRecord[];
    });
  } finally {
    await page.close();
  }
}
