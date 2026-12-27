import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { toBookmarksHtml } from '../../src/backup/bookmarks-html';
import { makeLibrary } from '../support/generate';
import { expect, holdFiles, open, savePage, test } from './fixtures';

const choose = (page: Page, name: string, text: string) =>
  page.getByLabel('File to import').setInputFiles({ name, mimeType: 'text/html', buffer: Buffer.from(text) });
const bookmarks = (n: number) => toBookmarksHtml(makeLibrary(n).pages);

test('previews, imports, and then has nothing more to add', async ({ context }) => {
  await savePage(context, 'https://example.com/mine');
  const page = await open(context, 'options.html');
  await choose(page, 'b.html', bookmarks(1200));
  await expect(page.getByText('1,200 new pages')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('Import cancelled. Nothing was changed.')).toBeVisible();

  await choose(page, 'b.html', bookmarks(1200));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 1,200 pages')).toBeVisible();
  await choose(page, 'b.html', bookmarks(1200));
  await expect(page.getByText('Everything in this file is already in your library')).toBeVisible();

  const library = await open(context, 'library.html');
  await expect(library.getByRole('button', { name: /^Inbox/ })).toHaveText('Inbox1');
  await expect(library.getByRole('button', { name: /^Everything/ })).toHaveText('Everything1,201');
});

test('names what a Memex file has that is not imported, before and after', async ({ context }) => {
  const page = await open(context, 'options.html');
  const file = {
    format: 'memex-v1-export', version: 2, collections: [{ name: 'Inner', parent: 'Outer' }, { name: 'Outer', parent: null }],
    pages: [{ url: 'https://example.com/m', title: 'M', spaces: ['Inner'], text: 'words', mystery: 1, annotations: [] }],
  };
  await choose(page, 'library.json', JSON.stringify(file));
  await expect(page.getByText('2 new collections')).toBeVisible();
  for (const what of ['saved page text (1 page)', 'mystery (1 page)']) await expect(page.getByText(what)).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 1 page')).toBeVisible();
  await expect(page.getByText('saved page text (1 page)')).toBeVisible();
  const library = await open(context, 'library.html');
  await library.getByRole('button', { name: /^Outer/ }).click();
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
});

test('leaves out pages that were deleted or moved, and lists them before and after', async ({ context }) => {
  const page = await open(context, 'options.html');
  const entry = (name: string) => ({
    url: `https://example.com/${name}`, title: `Page ${name}`, spaces: [],
    annotations: [{ id: name, quote: `Words of ${name}`, note: '', color: null, created: null, edited: null, selector: null }],
  });
  const memex = (...names: string[]) => JSON.stringify({ format: 'memex-v1-export', version: 1, pages: names.map(entry) });
  await choose(page, 'library.json', memex('gone', 'old'));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 2 pages')).toBeVisible();

  const library = await open(context, 'library.html');
  const details = library.getByRole('complementary');
  await library.getByRole('button', { name: /^Everything/ }).click();
  await library.getByRole('option', { name: /Page gone/ }).click();
  await details.getByRole('button', { name: 'Delete' }).click();
  await details.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
  await library.getByRole('option', { name: /Page old/ }).click();
  await details.getByRole('button', { name: 'Edit' }).click();
  await details.getByLabel('URL').fill('https://example.com/new');
  await details.getByRole('button', { name: 'Save changes' }).click();
  await expect(details.getByRole('link', { name: 'Open page' })).toHaveAttribute('href', 'https://example.com/new');

  await choose(page, 'library.json', memex('gone', 'old'));
  await expect(page.getByRole('heading', { name: 'There is nothing to add from this file' })).toBeVisible();
  await choose(page, 'library.json', memex('gone', 'old', 'third'));
  await expect(page.getByText('1 new page', { exact: true })).toBeVisible();
  const list = page.getByText('2 entries left out because you deleted the page or changed its address, with 1 highlight or note');
  const names = ['gone', 'old'].map((name) => page.getByText(`Page ${name} (https://example.com/${name})`));
  await list.click();
  for (const name of names) await expect(name).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 1 page and 1 highlight or note')).toBeVisible();
  await list.click();
  for (const name of names) await expect(name).toBeVisible();

  await library.reload();
  await library.getByRole('button', { name: /^Everything/ }).click();
  await expect(library.getByText('2 items', { exact: true })).toBeVisible();
  await expect(library.getByRole('option', { name: /Page gone/ })).toHaveCount(0);
  await expect(library.getByRole('option', { name: /Page old/ })).toHaveCount(1);
});

test('brings Diigo highlights to a saved page, and puts it in the inbox if it is marked to read later', async ({ context }) => {
  const page = await open(context, 'options.html');
  const run = async (highlights: object[], inbox: boolean) => {
    const pages = [{ url: 'https://example.com/d', title: 'From Diigo', description: '', tags: [], saved: '2020-01-02T03:04:05.000Z', private: true, ...(inbox ? { inbox } : {}), annotations: highlights }];
    await choose(page, 'diigo-import.json', JSON.stringify({ format: 'ineedaname-import', version: 1, source: 'diigo', collections: [], pages }));
  };
  const one = { id: '1', quote: '<p>Fish &amp; <b>chips</b></p>', note: '', created: null, edited: null, original: { place: 1 } };
  await run([one], false);
  await expect(page.getByText('Imported pages go straight to your library, not to your inbox.')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 1 page and 1 highlight or note')).toBeVisible();

  await run([{ ...one, note: 'With salt' }, { ...one, id: '2', quote: 'Peas', original: { place: 2 } }], true);
  for (const line of ['1 new highlight or note', '1 highlight gaining a note', '1 page going to your inbox, because the file marks them to read later']) {
    await expect(page.getByText(line, { exact: true })).toBeVisible();
  }
  await expect(page.getByText('All other pages go straight to your library')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added a note to 1 highlight already there')).toBeVisible();
  await expect(page.getByText('Put 1 page in your inbox')).toBeVisible();

  const library = await open(context, 'library.html');
  await library.getByRole('button', { name: /^Inbox/ }).click();
  await library.getByRole('option', { name: /From Diigo/ }).click();
  const details = library.getByRole('complementary');
  for (const words of ['2 highlights', 'Fish & chips', 'With salt', 'Peas']) await expect(details.getByText(words, { exact: true })).toBeVisible();
});

test('lists undated highlights in the order of the file, and dated ones by date', async ({ context }) => {
  const page = await open(context, 'options.html');
  // The database gives them by id, which is neither order.
  const highlight = (id: string, quote: string, place: number, created: string | null = null) => ({ id, quote, note: '', created, edited: null, original: { place } });
  const pages = [
    { url: 'https://example.com/u', title: 'Undated', annotations: [highlight('c', 'First', 1), highlight('a', 'Second', 2), highlight('d', 'Third', 3), highlight('b', 'Fourth', 4)] },
    { url: 'https://example.com/w', title: 'With dates', annotations: [highlight('e', 'Newer', 1, '2021-01-01T00:00:00.000Z'), highlight('f', 'Older', 2, '2020-01-01T00:00:00.000Z')] },
  ];
  await choose(page, 'diigo-import.json', JSON.stringify({ format: 'ineedaname-import', version: 1, source: 'diigo', collections: [], pages }));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 2 pages and 6 highlights and notes')).toBeVisible();

  const library = await open(context, 'library.html');
  const quotes = library.getByRole('complementary').getByRole('blockquote');
  await library.getByRole('option', { name: /Undated/ }).click();
  await expect(quotes).toHaveText(['First', 'Second', 'Third', 'Fourth']);
  await library.getByRole('option', { name: /With dates/ }).click();
  await expect(quotes).toHaveText(['Older', 'Newer']);
});

test('works the preview out again if the library changed meanwhile', async ({ context }) => {
  const page = await open(context, 'options.html');
  const first = makeLibrary(1).pages[0]?.url ?? '';
  await choose(page, 'b.html', bookmarks(3));
  await expect(page.getByText('3 new pages')).toBeVisible();
  await savePage(context, first);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('2 new pages')).toBeVisible();
  await expect(page.getByText('Nothing has been imported yet', { exact: false })).toBeVisible();
});

test('an import that works after a failed one no longer shows the error', async ({ context }) => {
  const page = await open(context, 'options.html');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      IDBObjectStore.prototype.put = put;
      throw new DOMException('No space', 'QuotaExceededError');
    };
  });
  await choose(page, 'b.html', bookmarks(3));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const problem = page.getByText('Your library is as it was before.', { exact: false });
  await expect(problem).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Added 3 pages')).toBeVisible();
  await expect(problem).toBeHidden();
});

test('closing the page partway through leaves the library as it was', async ({ context }) => {
  await savePage(context, 'https://example.com/mine');
  const page = await open(context, 'options.html');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    IDBObjectStore.prototype.put = function (...args: [unknown, IDBValidKey?]) {
      if (this.name === 'pages' && ++calls === 10_000) document.documentElement.dataset.halfway = 'yes';
      return put.apply(this, args);
    };
  });
  await choose(page, 'b.html', bookmarks(40_000));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('html[data-halfway]').waitFor({ state: 'attached' });
  await page.close();
  const library = await open(context, 'library.html');
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
});

test('takes no second file while the first is being read', async ({ context }) => {
  const page = await open(context, 'options.html');
  const release = await holdFiles(page);
  await choose(page, 'b.html', bookmarks(3));
  await expect(page.getByText('Reading b.html...')).toBeVisible();
  await expect(page.getByLabel('File to import')).toBeDisabled();
  await release();
  await expect(page.getByText('3 new pages')).toBeVisible();
  await expect(page.getByLabel('File to import')).toBeEnabled();
});

test('takes no other file until the import has finished', async ({ context }) => {
  const page = await open(context, 'options.html');
  await choose(page, 'b.html', bookmarks(20_000));
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('Importing...')).toBeVisible();
  await expect(page.getByLabel('File to import')).toBeDisabled();
  await expect(page.getByText('Added 20,000 pages')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByLabel('File to import')).toBeEnabled();
});

test('refuses other files and says what it accepts', async ({ context }) => {
  const page = await open(context, 'options.html');
  await choose(page, 'notes.html', '<p>hello</p>');
  await expect(page.getByRole('alert').filter({ hasText: 'Choose a bookmark file' })).toBeVisible();
  await expect(page.getByLabel('File to import')).toBeEnabled();
});

test('settings take effect, and bookmarks export to a file', async ({ context, profile }) => {
  await savePage(context, 'https://example.com/a');
  const page = await open(context, 'options.html');
  await page.getByLabel('Make new saves private').uncheck();
  await page.getByRole('button', { name: 'Export bookmarks' }).click();
  await expect(page.getByText('Exported 1 bookmark.')).toBeVisible();
  const exported = () => fs.readdirSync(profile.downloads).filter((f) => /^bookmarks-.*\.html$/.test(f));
  await expect.poll(exported).toHaveLength(1);
  expect(fs.readFileSync(path.join(profile.downloads, exported()[0] ?? ''), 'utf8')).toContain('HREF="https://example.com/a"');
  await savePage(context, 'https://example.com/b', async (popup) => {
    await expect(popup.getByLabel('Private')).not.toBeChecked();
  });
  await page.reload();
  await expect(page.getByLabel('Make new saves private')).not.toBeChecked();
});
