import type { BrowserContext, Page } from '@playwright/test';
import type { AnnotationRecord, Snapshot } from '../../src/store/types';
import { makeLibrary } from '../support/generate';
import { expect, iconTitle, open, restore, savePage, tabIdFor, test } from './fixtures';

const PAGE = 'https://example.com/article';
const FIRST = 'The harbour was quiet that morning, and nobody saw the small boat leave.';
const SECOND = 'Later on the wind rose, and with it came the rain that people still talk about.';
const BODY = `<h1>Harbour</h1><p id="first">${FIRST}</p><p id="second">${SECOND}</p>`;

/** Serves this as every page of example.com, or by path. */
async function serve(context: BrowserContext, body: string | ((path: string) => string)) {
  await context.route('https://example.com/**', (route) => route.fulfill({
    contentType: 'text/html', body: `<!doctype html><title>Harbour news</title><body>${typeof body === 'string' ? body : body(new URL(route.request().url()).pathname)}`,
  }));
}

async function visit(context: BrowserContext, address = PAGE): Promise<Page> {
  const site = await context.newPage();
  await site.goto(address);
  return site;
}

/** The text of what is drawn, in the order of the page. */
const drawn = (site: Page) => site.evaluate(() => {
  const ranges = [...(CSS.highlights.get('ineedaname') ?? [])] as Range[];
  return ranges.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b)).map((r) => r.toString());
});

/** Selects an element's text with the mouse, as a user would. */
const select = (site: Page, selector: string) => site.locator(selector).click({ clickCount: 3 });
const highlight = async (site: Page, selector: string) => {
  await select(site, selector);
  await site.getByRole('button', { name: 'Highlight', exact: true }).click();
};

/** Has Chrome report one of the extension's shortcuts, as a test cannot press them. */
async function shortcut(context: BrowserContext, site: Page, command: 'highlight-selection' | 'open-panel') {
  const id = await tabIdFor(context, site.url());
  const [worker] = context.serviceWorkers();
  if (!worker) throw new Error('no worker');
  await worker.evaluate(async ([id, command]) => {
    const event = chrome.commands.onCommand as unknown as { dispatch: (command: string, tab: chrome.tabs.Tab) => void };
    event.dispatch(command, await chrome.tabs.get(id));
  }, [id, command] as const);
}

interface Seed { quote: string; note?: string; selector?: unknown; url?: string }
/** A library with highlights as an import leaves them. */
function seeded(...seeds: Seed[]): Snapshot {
  const data = makeLibrary(1, 1);
  const [page] = data.pages;
  const [annotation] = data.annotations;
  if (!page || !annotation) throw new Error('empty');
  const addresses = [...new Set(seeds.map((s) => s.url ?? PAGE))];
  data.pages = addresses.map((url) => ({ ...page, url, key: url.replace('https://', ''), title: 'Harbour', inbox: 0 }));
  data.annotations = seeds.map(({ quote, note = '', selector = null, url = PAGE }, i): AnnotationRecord => ({
    ...annotation, id: `diigo:${i}`, pageKey: url.replace('https://', ''), quote, note, selector, original: { place: i }, createdAt: null, updatedAt: null, source: 'diigo',
  }));
  return data;
}

/** The stored highlights of the page, read in an extension page. */
async function stored(context: BrowserContext): Promise<AnnotationRecord[]> {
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

test.describe('making highlights', () => {
  test('highlights a selection on an unsaved page, saves the page, and draws it on return', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    await highlight(site, '#first');
    await expect(site.getByRole('status')).toHaveText('Highlighted. The page is saved to your inbox.');
    await expect.poll(() => drawn(site)).toEqual([FIRST]);
    await expect.poll(() => iconTitle(context, PAGE)).toBe('Saved in your library');
    await highlight(site, '#second');
    await expect(site.getByRole('status')).toHaveText('Highlighted.');

    await site.reload();
    await expect.poll(() => drawn(site)).toEqual([FIRST, SECOND]);
    const library = await open(context, 'library.html');
    await library.getByRole('option', { name: /Harbour news/ }).click();
    await expect(library.getByText('In your inbox', { exact: false })).toBeVisible();
    await expect(library.getByText('Private.', { exact: false })).toBeVisible();
    await expect(library.locator('blockquote', { hasText: FIRST })).toBeVisible();
  });

  test('leaves a page that was read as read', async ({ context }) => {
    await serve(context, BODY);
    const site = await savePage(context, PAGE);
    const library = await open(context, 'library.html');
    await library.getByRole('option', { name: /Harbour news/ }).click();
    await library.getByRole('button', { name: 'Mark as read' }).click();
    await site.bringToFront();
    await highlight(site, '#first');
    await expect(site.getByRole('status')).toHaveText('Highlighted.');
    await expect(library.locator('blockquote', { hasText: FIRST })).toBeVisible();
    await expect(library.getByRole('button', { name: 'Move to inbox' })).toBeVisible();
  });

  test('offers nothing in fields and editors', async ({ context }) => {
    await serve(context, `<input id="field" value="Some words here"><div id="editor" contenteditable>Other words here</div><textarea id="area">More words here</textarea>${BODY}`);
    const site = await visit(context);
    for (const id of ['#field', '#editor', '#area']) {
      await select(site, id);
      await site.evaluate(() => new Promise((done) => setTimeout(done, 50)));
      await expect(site.getByRole('button', { name: 'Highlight', exact: true })).toBeHidden();
    }
    await select(site, '#first');
    await expect(site.getByRole('button', { name: 'Highlight', exact: true })).toBeVisible();
  });

  test('stops offering when the selection ends', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    const offer = site.getByRole('button', { name: 'Highlight', exact: true });
    await select(site, '#first');
    await expect(offer).toBeVisible();
    await offer.focus();
    await expect(offer).toBeFocused();
    await site.evaluate(() => getSelection()?.removeAllRanges());
    await expect(offer).toBeHidden();
  });

  test('works by shortcut, says when nothing is selected, and does not highlight twice', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    await shortcut(context, site, 'highlight-selection');
    await expect(site.getByRole('status')).toHaveText('Select some text on the page first.');
    for (const said of ['Highlighted. The page is saved to your inbox.', 'That text is already highlighted.']) {
      await select(site, '#first');
      await shortcut(context, site, 'highlight-selection');
      await expect(site.getByRole('status')).toHaveText(said);
      await expect.poll(() => drawn(site)).toEqual([FIRST]);
    }
    expect(await stored(context)).toHaveLength(1);
  });

  test('keeps a selection across paragraphs, and part of a word', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    const pick = (from: [string, number], to: [string, number]) => site.evaluate(([from, to]) => {
      const node = (id: string) => document.querySelector(id)?.firstChild as Text;
      getSelection()?.setBaseAndExtent(node(from[0]), from[1], node(to[0]), to[1]);
    }, [from, to] as const);
    await pick(['#first', 60], ['#second', 9]);
    await shortcut(context, site, 'highlight-selection');
    await expect.poll(() => drawn(site)).toEqual([FIRST.slice(61) + SECOND.slice(0, 8)]);
    await pick(['#first', 5], ['#first', 8]);
    await shortcut(context, site, 'highlight-selection');
    await site.reload();
    await expect.poll(() => drawn(site)).toEqual([FIRST.slice(5, 8), FIRST.slice(61) + SECOND.slice(0, 8)]);
  });

  test('says why when a highlight cannot be stored, and draws nothing', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    await select(site, '#first');
    const [worker] = context.serviceWorkers();
    await worker?.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await site.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect(site.getByRole('alert')).not.toBeEmpty();
    expect(await drawn(site)).toEqual([]);
    expect(await stored(context)).toEqual([]);
  });

  test('keeps the second of two equal words apart from the first', async ({ context }) => {
    await serve(context, '<p>One <b id="a">boat</b> came in.</p><p>Another <b id="b">boat</b> went out.</p>');
    const site = await visit(context);
    await site.locator('#b').dblclick();
    await site.getByRole('button', { name: 'Highlight', exact: true }).click();
    await expect.poll(() => drawn(site)).toHaveLength(1);
    await site.reload();
    await expect.poll(() => site.evaluate(() => [...(CSS.highlights.get('ineedaname') ?? [])].map((r) => (r as Range).startContainer.parentElement?.id))).toEqual(['b']);
  });
});

test.describe('drawing on return', () => {
  test('draws imported highlights, changed text, and visible copies only', async ({ context }) => {
    const long = 'A long passage that was imported from another tool, with its words as they were at that time.';
    await restore(context, seeded({ quote: FIRST }, { quote: long }, { quote: 'Only the menu says this' }, { quote: 'boat leaves' }, { quote: SECOND }));
    const changed = long.replace('another tool', 'some other tool');
    await serve(context, `<div hidden>${SECOND} Only the menu says this</div>${BODY}<p>${changed}</p><p>The boat leaver</p>`);
    const site = await visit(context);
    await expect.poll(() => drawn(site)).toEqual([FIRST, SECOND, changed]);
  });

  test('draws text that loads late, but not a loosely similar passage', async ({ context }) => {
    await restore(context, seeded({ quote: SECOND }, { quote: FIRST }));
    await serve(context, `<p>The harbour was busy that evening, and everybody saw the large ship arrive.</p><script>setTimeout(() => { const p = document.createElement('p'); p.textContent = ${JSON.stringify(SECOND)}; document.body.append(p); }, 10000)</script>`);
    const site = await visit(context);
    await expect.poll(() => drawn(site), { timeout: 14_000 }).toEqual([SECOND]);
  });

  test('follows a change of address without a reload', async ({ context }) => {
    await restore(context, seeded({ quote: FIRST }, { quote: SECOND, url: 'https://example.com/other' }));
    await serve(context, BODY);
    const site = await visit(context);
    await expect.poll(() => drawn(site)).toEqual([FIRST]);
    await site.evaluate(() => history.pushState({}, '', '/other'));
    await expect.poll(() => drawn(site)).toEqual([SECOND]);
    await site.evaluate(() => history.pushState({}, '', '/third'));
    await expect.poll(() => drawn(site)).toEqual([]);
    await highlight(site, '#first');
    await expect(site.getByRole('status')).toContainText('Highlighted.');
    expect((await stored(context)).find((a) => a.source === 'ineedaname')?.pageKey).toBe('example.com/third');
  });

  test('follows an import and a deletion of the page', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    await restore(context, seeded({ quote: FIRST }));
    await expect.poll(() => drawn(site)).toEqual([FIRST]);
    const library = await open(context, 'library.html');
    await library.getByRole('option', { name: /Harbour/ }).click();
    await library.getByRole('button', { name: 'Delete', exact: true }).click();
    await library.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(() => drawn(site)).toEqual([]);
  });

  test('remembers where an imported highlight was, but not an approximate one, and only once', async ({ context }) => {
    let extra = '';
    await restore(context, seeded({ quote: FIRST }, { quote: SECOND.replace('people', 'persons') }));
    await serve(context, () => extra + BODY);
    const site = await visit(context);
    await expect.poll(async () => (await stored(context)).map((a) => a.selector !== null), { timeout: 10_000 }).toEqual([true, false]);
    await expect.poll(() => drawn(site)).toEqual([FIRST, SECOND]);
    const before = await stored(context);
    expect(before[0]).toMatchObject({ quote: FIRST, updatedAt: null, createdAt: null });

    extra = `<p id="copy">${FIRST}</p>`;
    await site.reload();
    await expect.poll(() => drawn(site)).toEqual([FIRST, SECOND]);
    expect(await site.evaluate(() => [...(CSS.highlights.get('ineedaname') ?? [])].map((r) => (r as Range).startContainer.parentElement?.id))).toContain('first');
    expect(await stored(context)).toEqual(before);
  });
});

test.describe('removing', () => {
  test('asks first, on a click on the highlight', async ({ context }) => {
    await restore(context, seeded({ quote: FIRST }));
    await serve(context, BODY);
    const site = await visit(context);
    await expect.poll(() => drawn(site)).toEqual([FIRST]);
    await site.locator('#second').click({ position: { x: 5, y: 5 } });
    await expect(site.getByRole('button', { name: 'Remove highlight' })).toBeHidden();
    await site.locator('#first').click({ position: { x: 30, y: 8 } });
    await site.getByRole('button', { name: 'Remove highlight' }).click();
    await expect(site.getByRole('button', { name: 'Cancel' })).toBeFocused();
    expect(await drawn(site)).toEqual([FIRST]);
    await site.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(site.getByRole('status')).toHaveText('Highlight removed.');
    await expect.poll(() => drawn(site)).toEqual([]);
    const library = await open(context, 'library.html');
    await library.getByRole('option', { name: /Harbour/ }).click();
    await expect(library.locator('blockquote')).toHaveCount(0);
  });

  test('leaves highlighted links alone', async ({ context }) => {
    await restore(context, seeded({ quote: 'Go to the next page' }));
    await serve(context, (path) => (path === '/next' ? 'Next' : '<p><a href="/next">Go to the next page</a></p>'));
    const site = await visit(context);
    await expect.poll(() => drawn(site)).toHaveLength(1);
    await site.getByRole('link').click();
    await expect(site).toHaveURL('https://example.com/next');
  });
});

test.describe('the panel', () => {
  const GONE = 'These words were taken off the page a long time ago.';

  test('shows what is missing, tied, changed and drawn, and jumps', async ({ context }) => {
    await restore(context, seeded(
      { quote: SECOND, note: 'My own note' }, { quote: GONE, note: 'About the lost words' }, { quote: 'said twice here' }, { quote: FIRST.replace('quiet', 'silent') },
    ));
    // Styles that would break it if they applied.
    await serve(context, `<style>* { display: block !important; font-size: 40px !important; color: white !important; position: static !important }</style>
      <p>It is said twice here.</p><p>Yes, said twice here.</p><p>${FIRST}</p><div style="height:4000px"></div><p>${SECOND}</p>`);
    const site = await visit(context);
    const tab = site.getByRole('button', { name: /4 highlights/ });
    await expect(tab).toBeVisible();
    await expect(tab).not.toContainText('missing');
    await tab.click();
    const panel = site.getByRole('region', { name: 'Highlights on this page' });
    await expect(panel.getByRole('listitem').filter({ hasText: GONE })).toContainText('Looking for it on this page...');
    await expect(panel.getByRole('listitem').filter({ hasText: GONE })).toContainText('No longer on this page', { timeout: 20_000 });
    await expect(panel.getByRole('listitem').filter({ hasText: GONE })).toContainText('About the lost words');
    await expect(panel.getByRole('listitem').filter({ hasText: 'said twice here' })).toContainText('This text is on the page more than once');
    await expect(panel.getByRole('listitem').filter({ hasText: 'silent' })).toContainText('The text has changed since');
    await expect(panel.getByRole('listitem').filter({ hasText: SECOND })).toContainText('My own note');
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(site.getByRole('button', { name: /4 highlights/ })).toContainText('1 missing');

    await site.getByRole('button', { name: /4 highlights/ }).click();
    await expect(panel.getByRole('listitem').first()).toContainText(GONE);
    await panel.getByRole('button', { name: SECOND }).click();
    await expect(site.locator('p').last()).toBeInViewport();
    expect(await site.evaluate(() => new XMLSerializer().serializeToString(document))).not.toContain('My own note');
    await site.screenshot({ path: test.info().outputPath('panel.png') });
  });

  test('works by keyboard, and removes a missing highlight', async ({ context }) => {
    await restore(context, seeded({ quote: GONE }, { quote: FIRST }));
    await serve(context, `<button id="own">Own</button>${BODY}`);
    const site = await visit(context);
    await expect.poll(() => drawn(site)).toEqual([FIRST]);
    await site.locator('#own').focus();
    await shortcut(context, site, 'open-panel');
    const panel = site.getByRole('region', { name: 'Highlights on this page' });
    await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused();
    await site.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(site.locator('#own')).toBeFocused();

    await shortcut(context, site, 'open-panel');
    await site.keyboard.press('Tab');
    await expect(panel.getByRole('listitem').filter({ hasText: GONE }).getByRole('button', { name: 'Remove highlight' })).toBeFocused();
    await site.keyboard.press('Enter');
    await expect(panel.getByText('Remove this highlight?')).toBeVisible();
    await site.keyboard.press('Shift+Tab');
    await site.keyboard.press('Enter');
    await expect(panel.getByRole('listitem')).toHaveCount(1);
    await expect(panel.getByRole('button', { name: FIRST })).toBeFocused();
    await expect.poll(async () => (await stored(context)).filter((a) => a.deleted === null).map((a) => a.quote)).toEqual([FIRST]);
  });

  test('comes back when the page removes it', async ({ context }) => {
    await restore(context, seeded({ quote: FIRST }));
    await serve(context, BODY);
    const site = await visit(context);
    const tab = site.getByRole('button', { name: /1 highlight/ });
    await expect(tab).toBeVisible();
    await site.evaluate(() => document.querySelector('ineedaname-highlights')?.remove());
    await expect(tab).toBeVisible();
  });

  test('is not there without highlights, and comes with the first', async ({ context }) => {
    await serve(context, BODY);
    const site = await visit(context);
    await shortcut(context, site, 'open-panel');
    await expect(site.getByRole('status')).toHaveText('There are no highlights on this page.');
    await highlight(site, '#first');
    await expect(site.getByRole('button', { name: /1 highlight/ })).toBeVisible();
  });
});
