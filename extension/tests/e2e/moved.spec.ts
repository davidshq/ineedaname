import type { BrowserContext, Page } from '@playwright/test';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Snapshot } from '../../src/store/types';
import { expect, iconTitle, open, openPopup, restore, savePage, test as base } from './fixtures';
import { drawn, highlight, seeded, stored, visit } from './highlighting';

const WORDS = [
  'The harbour was quiet that morning, and nobody saw the small boat leave.',
  'Later on the wind rose, and with it came the rain that people still talk about.',
  'By noon the ferries had stopped, which had not happened in eleven years.',
] as const;
const OTHER = 'A page about something else entirely, with nothing of the story in it.';
const MORE = 'A paragraph that nobody has marked so far.';
const article = (...texts: string[]) => texts.map((t, i) => `<p id="p${i}">${t}</p>`).join('');

type Reply = string | { status: number; body?: string; to?: string; wait?: Promise<void> };
/**
 * A real server, as redirects made up by the test tool are not reported as Chrome reports real ones. The two names are
 * two sites to Chrome.
 */
interface Site { old: string; other: string; pages: Record<string, Reply> }

const test = base.extend<{ site: Site }>({
  site: async ({ context }, use) => {
    const pages: Site['pages'] = {};
    const server = http.createServer((request, response) => void (async () => {
      const reply = pages[new URL(request.url ?? '', 'http://x').pathname] ?? { status: 404 };
      const { status, body = '<p>Nothing here.</p>', to, wait } = typeof reply === 'string' ? { status: 200, body: reply } as Exclude<Reply, string> : reply;
      await wait;
      response.writeHead(status, { 'content-type': 'text/html', 'cache-control': 'no-store', ...(to ? { location: to } : {}) });
      response.end(`<!doctype html><title>Harbour news</title><body>${body}`);
    })());
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
    const { port } = server.address() as AddressInfo;
    const [old, other] = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
    for (const origin of [old, other]) await context.route(`${origin}/**`, (route) => route.continue());
    await use({ old, other, pages });
    server.closeAllConnections();
    await new Promise((done) => { server.close(done); });
  },
});

/** A library with these highlights on /old, saved on 3 May 2014. */
function library(site: Site, quotes: readonly string[], more: string[] = []): Snapshot {
  const data = seeded(...quotes.map((quote, i) => ({ quote, note: i ? '' : 'My own note', url: `${site.old}/old` })), ...more.map((url) => ({ quote: OTHER, url })));
  data.pages = data.pages.map((p) => ({ ...p, savedAt: Date.UTC(2014, 4, 3, 12) }));
  return data;
}

/** What is stored in this browser about visits and tabs, and the pages. */
async function records(context: BrowserContext) {
  const page = await open(context, 'offscreen.html');
  try {
    return await page.evaluate(async () => {
      const request = indexedDB.open('library');
      const db = await new Promise<IDBDatabase>((done, fail) => { request.onsuccess = () => done(request.result); request.onerror = fail; });
      const all = async <T>(table: string) => {
        const rows = db.transaction(table).objectStore(table).getAll();
        await new Promise((done) => { rows.onsuccess = done; });
        return rows.result as T[];
      };
      const visits = await all<{ key: string; state: string; found: number; leadsTo: string | null }>('visits');
      const arrivals = (await all<{ name: string }>('meta')).filter((r) => r.name.startsWith('arrival:'));
      const pages = await all<Record<string, unknown> & { key: string; url: string; deleted: string | null }>('pages');
      db.close();
      return { visits, arrivals, pages: pages.filter((p) => p.deleted === null) };
    });
  } finally {
    await page.close();
  }
}

const panelOf = (site: Page) => site.getByRole('region', { name: 'Highlights on this page' });
async function openPanel(site: Page) {
  await site.getByRole('button', { name: /highlights?/ }).first().click();
  return panelOf(site);
}
const ended = { timeout: 20_000 };
const ARCHIVE = 'Look for a copy in the Internet Archive';

test.describe('a page that moved', () => {
  test('shows its highlights at the new address, also when that is opened directly later', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: `${site.other}/new` };
    site.pages['/new'] = article(WORDS[0], WORDS[1], MORE);
    const page = await visit(context, `${site.old}/old`);
    expect(page.url()).toBe(`${site.other}/new`);
    await expect.poll(() => drawn(page)).toEqual([WORDS[0], WORDS[1]]);
    await expect(page.getByRole('status')).toHaveText('Saved under another address.');
    const panel = await openPanel(page);
    await expect(panel).toContainText(`You saved this page under another address. 2 of its 3 highlights are here. The saved address: ${site.old}/old`);
    await expect.poll(async () => (await records(context)).visits).toMatchObject([{ state: 'moved', found: 2 }]);
    await page.close();

    const later = await visit(context, `${site.other}/new`);
    await expect.poll(() => drawn(later)).toEqual([WORDS[0], WORDS[1]]);
    await expect(await openPanel(later)).toContainText('2 of its 3 highlights are here');
  });

  test('is recognized after a plain click in the library, and after a chain of redirects', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 302, to: '/between' };
    site.pages['/between'] = { status: 308, to: `${site.other}/new` };
    site.pages['/new'] = article(...WORDS);
    const list = await open(context, 'library.html');
    await list.getByRole('listbox').getByRole('option').first().click();
    const [page] = await Promise.all([context.waitForEvent('page'), list.getByRole('link', { name: 'Open page' }).click()]);
    await expect.poll(() => drawn(page)).toEqual([...WORDS]);
    expect(page.url()).toBe(`${site.other}/new`);
  });

  test('is recognized after a link in the same tab, and when the worker stops on the way', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    let release = () => {};
    site.pages['/start'] = '<a href="/old">An old link</a>';
    site.pages['/old'] = { status: 301, to: '/new', wait: new Promise<void>((done) => { release = done; }) };
    site.pages['/new'] = article(...WORDS);
    const page = await visit(context, `${site.old}/start`);
    await page.getByRole('link', { name: 'An old link' }).click({ noWaitAfter: true });
    await expect.poll(async () => (await records(context)).arrivals).toHaveLength(1);
    const cdp = await context.newCDPSession(await open(context, 'offscreen.html'));
    const worker = async () => (await cdp.send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker');
    const running = await worker();
    if (!running) throw new Error('no worker');
    await cdp.send('Target.closeTarget', { targetId: running.targetId });
    await expect.poll(async () => (await worker())?.targetId).toBeUndefined();
    release();
    await page.waitForURL(`${site.old}/new`);
    await expect.poll(() => drawn(page)).toEqual([...WORDS]);
  });

  test('shows nothing of another page, but says so, and nothing when that is opened later', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: '/' };
    site.pages['/'] = article(OTHER);
    const page = await visit(context, `${site.old}/old`);
    const panel = await openPanel(page);
    await expect(panel).toContainText('Looking for it on this page...');
    await expect(panel).not.toContainText('now leads here');
    await expect(panel).toContainText(`The address you saved now leads here. None of its 3 highlights are on this page. The saved address: ${site.old}/old`, ended);
    await expect(panel.getByRole('button', { name: 'Use this address' })).toHaveCount(0);
    await expect(panel.getByRole('link', { name: ARCHIVE })).toBeVisible();
    expect(await drawn(page)).toEqual([]);

    // Its highlights being absent cannot be waited for, so the answer to something later is.
    const later = await visit(context, `${site.old}/`);
    await highlight(later, '#p0');
    await expect(later.getByRole('status')).toHaveText('Highlighted. The page is saved to your inbox.');
    await expect(later.getByRole('button', { name: /^1 highlight/ })).toBeVisible();
  });

  test('offers nothing for text that is there more than once, as none of it is drawn', async ({ context, site }) => {
    await restore(context, library(site, ['Email', WORDS[0]]));
    site.pages['/old'] = { status: 302, to: '/sign-in' };
    site.pages['/sign-in'] = '<p>Email</p><p>Email or phone</p>';
    const page = await visit(context, `${site.old}/old`);
    const panel = await openPanel(page);
    await expect(panel).toContainText('This text is on the page more than once');
    await expect(panel).toContainText('now leads here', ended);
    await expect(panel.getByRole('button', { name: 'Use this address' })).toHaveCount(0);
    await expect.poll(async () => (await records(context)).visits).toMatchObject([{ state: 'moved', found: 0 }]);
  });

  for (const change of ['is deleted', 'gets another address'] as const) {
    test(`loses its highlights in an open tab when it ${change} in the library`, async ({ context, site }) => {
      await restore(context, library(site, WORDS));
      site.pages['/old'] = { status: 301, to: '/new' };
      site.pages['/new'] = article(...WORDS);
      const page = await visit(context, `${site.old}/old`);
      await expect.poll(() => drawn(page), 'drawn before the change').toEqual([...WORDS]);
      const list = await open(context, 'library.html');
      await list.getByRole('listbox').getByRole('option').first().click();
      const details = list.getByRole('complementary');
      if (change === 'is deleted') {
        await details.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(details.getByText(/^Delete this page and/)).toBeVisible();
        await details.getByRole('button', { name: 'Delete', exact: true }).click();
      } else {
        await details.getByRole('button', { name: 'Edit' }).click();
        await details.getByLabel('URL').fill(`${site.old}/third`);
        await details.getByRole('button', { name: /^Save/ }).click();
      }
      await expect.poll(() => drawn(page), 'drawn after the change').toEqual([]);
    });
  }

  test('leaves a new address that is saved too as it is', async ({ context, site }) => {
    await restore(context, library(site, WORDS, [`${site.old}/new`]));
    const before = (await records(context)).pages;
    site.pages['/old'] = { status: 301, to: '/new' };
    site.pages['/new'] = article(...WORDS, OTHER);
    const page = await visit(context, `${site.old}/old`);
    await expect.poll(() => drawn(page)).toEqual([OTHER]);
    await expect(await openPanel(page)).not.toContainText('another address');
    expect((await records(context)).pages).toEqual(before);
  });

  test('keeps new highlights, and takes removed ones, under the saved page', async ({ context, site }) => {
    await restore(context, library(site, [WORDS[0]]));
    site.pages['/old'] = { status: 301, to: '/new' };
    site.pages['/new'] = article(WORDS[0], MORE);
    const page = await visit(context, `${site.old}/old`);
    await expect.poll(() => drawn(page)).toEqual([WORDS[0]]);
    await highlight(page, '#p1');
    await expect(page.getByRole('status')).toHaveText('Highlighted.');
    await expect.poll(() => drawn(page)).toEqual([WORDS[0], MORE]);
    const before = await records(context);
    expect(before.pages).toHaveLength(1);
    expect(new Set((await stored(context)).map((a) => a.pageKey))).toEqual(new Set([before.pages[0]?.key]));

    await page.locator('#p0').click({ position: { x: 30, y: 8 } });
    await page.getByRole('button', { name: 'Remove highlight' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect.poll(() => drawn(page)).toEqual([MORE]);
    expect((await stored(context)).filter((a) => a.deleted === null).map((a) => a.quote)).toEqual([MORE]);
  });
});

test.describe('the user\'s answer', () => {
  test('"Use this address" changes the address and nothing else, by keyboard', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    const [before] = (await records(context)).pages;
    site.pages['/old'] = { status: 301, to: `${site.other}/new` };
    site.pages['/new'] = article(...WORDS);
    const page = await visit(context, `${site.old}/old`);
    const panel = await openPanel(page);
    await expect(panel).toContainText('All its 3 highlights are here');
    await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(panel.getByRole('button', { name: 'Use this address' })).toBeFocused();
    await page.screenshot({ path: test.info().outputPath('moved.png') });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText('Address updated.');
    await expect(panel).not.toContainText('another address');
    await expect(panel.getByRole('button', { name: 'Close' })).toBeFocused();
    await expect.poll(() => drawn(page)).toEqual([...WORDS]);

    const { pages, visits } = await records(context);
    const without = (p: Record<string, unknown> | undefined) => ({ ...p, key: '', url: '', stamps: {} });
    expect(pages).toHaveLength(1);
    expect(pages[0]?.url).toBe(`${site.other}/new`);
    expect(without(pages[0])).toEqual(without(before));
    expect(visits).toEqual([]);
    const highlights = await stored(context);
    expect(highlights.map((a) => [a.quote, a.note, a.pageKey])).toEqual(WORDS.map((w, i) => [w, i ? '' : 'My own note', pages[0]?.key]));
  });

  test('"Not the same page" takes the highlights off, for good', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: '/new' };
    site.pages['/new'] = article(...WORDS);
    const page = await visit(context, `${site.old}/old`);
    await (await openPanel(page)).getByRole('button', { name: 'Not the same page' }).click();
    await expect.poll(() => drawn(page)).toEqual([]);
    await expect(page.getByRole('button', { name: /highlights/ })).toHaveCount(0);
    await page.close();

    const again = await visit(context, `${site.old}/old`);
    await highlight(again, '#p1');
    await expect(again.getByRole('status')).toHaveText('Highlighted. The page is saved to your inbox.');
    await expect.poll(() => drawn(again)).toEqual([WORDS[1]]);
    expect((await records(context)).pages).toHaveLength(2);
  });

  test('is refused when the new address was saved meanwhile', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: '/new' };
    site.pages['/new'] = article(...WORDS);
    const page = await visit(context, `${site.old}/old`);
    const panel = await openPanel(page);
    await expect(panel.getByRole('button', { name: 'Use this address' })).toBeVisible();
    // Saved behind its back, as another tab's news may not have come yet.
    const other = await open(context, 'offscreen.html');
    await other.evaluate(async (address) => {
      const request = indexedDB.open('library');
      await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
      const pages = request.result.transaction('pages', 'readwrite').objectStore('pages');
      const all = pages.getAll();
      await new Promise((done) => { all.onsuccess = done; });
      const [page] = all.result as { key: string; url: string }[];
      if (!page) throw new Error('empty');
      const put = pages.put({ ...page, url: address, key: page.key.replace('/old', '/new') });
      await new Promise((done) => { put.onsuccess = done; });
      request.result.close();
    }, `${site.old}/new`);
    const before = (await records(context)).pages;
    await panel.getByRole('button', { name: 'Use this address' }).click();
    await expect(page.getByRole('alert')).toHaveText('This address is already in your library.');
    expect((await records(context)).pages).toEqual(before);
  });
});

test.describe('a page that is gone, refused or replaced', () => {
  for (const [status, short, text] of [
    [404, 'Page gone', 'This page is gone. The site answered 404.'],
    [410, 'Page gone', 'This page is gone. The site answered 410.'],
    [403, 'Page not shown', 'The site did not show this page. It answered 403.'],
    [503, 'Page not shown', 'The site did not show this page. It answered 503.'],
  ] as const) {
    test(`says so for ${status}, with what was highlighted and a link to a copy, without asking the archive`, async ({ context, site }) => {
      const asked: string[] = [];
      context.on('request', (r) => { if (r.url().includes('archive.org')) asked.push(r.url()); });
      await restore(context, library(site, WORDS));
      site.pages['/old'] = { status };
      const page = await visit(context, `${site.old}/old`);
      await expect(page.getByRole('status')).toHaveText(`${short}.`);
      const panel = await openPanel(page);
      await expect(panel).toContainText(text);
      if (short !== 'Page gone') await expect(panel).not.toContainText('gone');
      await expect(panel).toContainText(WORDS[0]);
      await expect(panel).toContainText('My own note');
      await expect(panel).toContainText("This sends the page's address to archive.org.");
      await page.screenshot({ path: test.info().outputPath('gone.png') });
      expect(asked).toEqual([]);
      const wanted = `https://web.archive.org/web/20140503/${site.old}/old`;
      const [copy] = await Promise.all([context.waitForEvent('page'), panel.getByRole('link', { name: ARCHIVE }).click()]);
      await copy.waitForURL(wanted);
      expect(asked).toEqual([wanted]);
    });
  }

  test('says so when a page that checks for robots changes its address and puts it back', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 403, body: `<script>
      history.replaceState(null, '', '/old/check');
      addEventListener('put-back', () => history.replaceState(null, '', '/old'));
    </script><p>Just a moment</p>` };
    const page = await visit(context, `${site.old}/old`);
    // The icon follows the address, so by then the extension has looked at the changed one.
    await expect.poll(() => iconTitle(context, `${site.old}/old/check`)).toBe('Save this page');
    await page.evaluate(() => dispatchEvent(new Event('put-back')));
    await expect(await openPanel(page)).toContainText('It answered 403.');
    await expect.poll(async () => (await records(context)).visits).toMatchObject([{ state: 'refused' }]);
  });

  test('says that none are left once it has finished looking, and the library shows it until it is good again', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = article(OTHER);
    const page = await visit(context, `${site.old}/old`);
    const panel = await openPanel(page);
    await expect(panel).toContainText('Looking for it on this page...');
    await expect(panel).not.toContainText('None of its');
    await expect(panel).toContainText('None of its 3 highlights are on this page now.', ended);
    await page.close();

    const list = await open(context, 'library.html');
    const details = list.getByRole('complementary');
    await list.getByRole('listbox').getByRole('option').first().click();
    await expect(details).toContainText(/On your last visit, .*20\d\d.*, none of its highlights were on the page\./);
    await expect(details.getByRole('link', { name: 'Look in the Internet Archive' })).toHaveAttribute('href', `https://web.archive.org/web/20140503/${site.old}/old`);

    site.pages['/old'] = article(WORDS[1]);
    const good = await visit(context, `${site.old}/old`);
    await expect.poll(() => drawn(good)).toEqual([WORDS[1]]);
    await expect(await openPanel(good)).toContainText('No longer on this page', ended);
    await expect(panelOf(good)).not.toContainText('None of its');
    await expect.poll(async () => (await records(context)).visits).toEqual([]);
    await list.reload();
    await list.getByRole('listbox').getByRole('option').first().click();
    await expect(details.getByRole('link', { name: 'Open page' })).toBeVisible();
    await expect(details).not.toContainText('On your last visit');
  });

  test('stores that a page without highlights is gone, but adds nothing to it', async ({ context, site }) => {
    site.pages['/plain'] = article(MORE);
    await (await savePage(context, `${site.old}/plain`)).close();
    site.pages['/plain'] = { status: 404 };
    const page = await visit(context, `${site.old}/plain`);
    await expect.poll(async () => (await records(context)).visits).toMatchObject([{ state: 'gone' }]);
    await expect(page.getByRole('button')).toHaveCount(0);
  });
});

test('nothing is kept about ordinary visits and addresses that are not saved', async ({ context, site }) => {
  await restore(context, library(site, WORDS));
  site.pages['/old'] = article(...WORDS);
  site.pages['/unsaved'] = { status: 301, to: '/new' };
  site.pages['/new'] = article(...WORDS);
  const good = await visit(context, `${site.old}/old`);
  await expect(await openPanel(good)).toContainText(WORDS[0]);
  await visit(context, `${site.old}/unsaved`);
  // The worker takes one tab's events in order, so when the last page is known the first ones are done.
  site.pages['/last'] = { status: 404 };
  await visit(context, `${site.old}/last`);
  expect(await records(context)).toMatchObject({ visits: [], arrivals: [] });
});

test('nothing is shown or kept where a saved address leads to a blocked site', async ({ context, site }) => {
  const data = library(site, WORDS);
  data.settings.blockedSites = ['localhost'];
  await restore(context, data);
  site.pages['/old'] = { status: 301, to: `${site.other}/new` };
  site.pages['/new'] = article(...WORDS);
  const page = await visit(context, `${site.old}/old`);
  await expect.poll(async () => (await records(context)).arrivals).toEqual([]);
  expect((await records(context)).visits).toEqual([]);
  expect(await drawn(page)).toEqual([]);
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('an archived copy shows the highlights and takes new ones for the saved page', async ({ context, site }) => {
  await restore(context, library(site, WORDS));
  await context.route('https://web.archive.org/**', (route) => route.fulfill({ contentType: 'text/html', body: article(...WORDS, MORE) }));
  const copy = await visit(context, `https://web.archive.org/web/20140510123456/${site.old}/old`);
  await expect.poll(() => drawn(copy)).toEqual([...WORDS]);
  await highlight(copy, '#p3');
  await expect(copy.getByRole('status')).toHaveText('Highlighted.');
  await expect.poll(() => drawn(copy)).toEqual([...WORDS, MORE]);
  await expect(await openPanel(copy)).toContainText('This is an archived copy of a page you saved.');
  const { pages, visits } = await records(context);
  expect([pages.length, visits]).toEqual([1, []]);
});

test.describe('the popup', () => {
  /** Saves a page without highlights, which then moves. */
  async function moved(context: BrowserContext, site: Site) {
    site.pages['/plain'] = article(MORE);
    await (await savePage(context, `${site.old}/plain`)).close();
    site.pages['/plain'] = { status: 301, to: '/moved' };
    site.pages['/moved'] = article(MORE);
    return (await openPopup(context, `${site.old}/plain`)).popup;
  }

  test('offers the new address for a page without highlights', async ({ context, site }) => {
    const popup = await moved(context, site);
    await expect(popup.getByRole('heading', { name: 'Saved under another address' })).toBeVisible();
    await expect(popup.getByText(`${site.old}/plain`)).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Use this address' })).toBeFocused();
    await popup.screenshot({ path: test.info().outputPath('popup.png') });
    await popup.getByRole('button', { name: 'Use this address' }).click();
    await expect(popup.getByRole('status')).toContainText('Address updated.');
    await expect(popup.getByRole('link', { name: 'Look in the Internet Archive' })).toHaveAttribute('href', new RegExp(`^https://web\\.archive\\.org/web/\\d{8}/${site.old}/moved$`));
    expect((await records(context)).pages.map((p) => p.url)).toEqual([`${site.old}/moved`]);
  });

  test('can save it as a separate page', async ({ context, site }) => {
    const popup = await moved(context, site);
    await popup.getByRole('button', { name: 'Save as a separate page' }).click();
    await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(popup.getByRole('status')).toContainText('Saved.');
    expect((await records(context)).pages.map((p) => p.url).sort()).toEqual([`${site.old}/moved`, `${site.old}/plain`]);
  });

  test('does not make the new address the default where none of the highlights are', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: '/' };
    site.pages['/'] = article(OTHER);
    const { popup } = await openPopup(context, `${site.old}/old`);
    await expect(popup.getByRole('button', { name: 'Use this address' })).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Save as a separate page' })).toBeFocused();
  });

  test('offers it with highlights too', async ({ context, site }) => {
    await restore(context, library(site, WORDS));
    site.pages['/old'] = { status: 301, to: '/new' };
    site.pages['/new'] = article(...WORDS);
    const { site: page, popup } = await openPopup(context, `${site.old}/old`);
    await popup.getByRole('button', { name: 'Use this address' }).click();
    await expect(popup.getByRole('status')).toContainText('Address updated.');
    await expect.poll(() => drawn(page)).toEqual([...WORDS]);
    await expect(await openPanel(page)).not.toContainText('another address');
  });
});
