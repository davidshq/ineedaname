import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { toBookmarksHtml } from '../../src/backup/bookmarks-html';
import { openBackup, writeBackup } from '../../src/backup/format';
import type { Snapshot } from '../../src/store/types';
import { makeFullLibrary, makeLibrary } from '../support/generate';
import { backupFiles, expect, holdFiles, holdReads, open, restore, savePage, test, url } from './fixtures';

const read = async (file: string) => (await openBackup(new Blob([fs.readFileSync(file)]))).data;
const byId = (data: Snapshot) => ({
  ...data,
  pages: [...data.pages].sort((a, b) => (a.key < b.key ? -1 : 1)),
  annotations: [...data.annotations].sort((a, b) => (a.id < b.id ? -1 : 1)),
});
/** From memory, which Playwright allows up to 50 MB. For larger ones there is restore(). */
async function chooseBackup(options: Page, data: Snapshot) {
  const buffer = Buffer.from(await (await writeBackup(data, Date.now())).arrayBuffer());
  await options.getByLabel('Backup file to restore').setInputFiles({ name: 'b.gz', mimeType: 'application/gzip', buffer });
}

test('Back up now writes a complete file to the backup folder', async ({ context, profile }) => {
  await savePage(context, 'https://example.com/a');
  const library = await open(context, 'library.html');
  await expect(library.getByText('No backup yet.')).toBeVisible();
  await library.getByRole('button', { name: 'Back up now' }).click();
  await expect(library.getByText(/^Last backup: /)).toBeVisible();
  const files = backupFiles(profile);
  expect(files).toHaveLength(1);
  expect((await read(files[0] ?? '')).pages.map((p) => p.key)).toEqual(['example.com/a']);
});

test('says so when the worker stops during Back up now, and can try again', async ({ context }) => {
  await savePage(context, 'https://example.com/a');
  const library = await open(context, 'library.html');
  await expect(library.getByText('No backup yet.')).toBeVisible();
  const release = await holdReads(context, 'annotations');
  await library.getByRole('button', { name: 'Back up now' }).click();
  await expect(library.getByText('Backing up...')).toBeVisible();
  const cdp = await context.newCDPSession(library);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await release();
  await expect(library.getByRole('alert').filter({ hasText: "The last backup didn't work" })).toBeVisible();
  await library.getByRole('button', { name: 'Try a backup now' }).click();
  await expect(library.getByText(/^Last backup: /)).toBeVisible();
  await expect(library.getByText("The last backup didn't work")).toBeHidden();
});

test('a full-size library restores into an empty profile unchanged', async ({ context, profile }) => {
  test.setTimeout(180_000);
  const data = makeFullLibrary();
  const options = await restore(context, data);
  await options.getByRole('button', { name: 'Back up now' }).click();
  await expect(options.getByText(/^Last backup: /)).toBeVisible({ timeout: 40_000 });
  const again = await read(backupFiles(profile)[0] ?? '');
  // Not toEqual on the whole: a failure would print 300,000 records. One at a time, as all are near the longest possible string.
  const [found, wanted] = [byId(again), byId(data)];
  for (const table of ['pages', 'annotations', 'collections'] as const) {
    expect(found[table]).toHaveLength(wanted[table].length);
    expect(found[table].findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(wanted[table][i]))).toBe(-1);
  }
  expect(found.settings).toEqual(wanted.settings);
});

test('restoring over a library backs it up first', async ({ context, profile }) => {
  await savePage(context, 'https://example.com/mine');
  const options = await open(context, 'options.html');
  await chooseBackup(options, makeLibrary(5));
  await options.getByRole('button', { name: 'Back up and replace my library' }).click();
  await expect(options.getByText(/^Restored 5 pages/)).toBeVisible();
  const [safety] = backupFiles(profile);
  expect(safety).toContain('before-restore');
  expect((await read(safety ?? '')).pages.map((p) => p.key)).toEqual(['example.com/mine']);
  const library = await open(context, 'library.html');
  await expect(library.getByText('5 items')).toBeVisible();
});

test('the bookmark export and the restore question are right without reading any highlight', async ({ context, profile }) => {
  const data = makeLibrary(10, 80);
  // Deletion records, which neither of them counts: a page and its 8 highlights.
  const [gone] = data.pages;
  if (!gone) throw new Error('empty');
  gone.deleted = gone.stamps.url;
  for (const a of data.annotations) if (a.pageKey === gone.key) a.deleted = gone.deleted;
  await (await restore(context, data)).close();
  const release = await holdReads(context, 'annotations');
  const options = await open(context, 'options.html');

  await options.getByRole('button', { name: 'Export bookmarks' }).click();
  await expect(options.getByText('Exported 9 bookmarks.')).toBeVisible();
  const exported = () => fs.readdirSync(profile.downloads).filter((f) => /^bookmarks-.*\.html$/.test(f));
  await expect.poll(exported).toHaveLength(1);
  expect(fs.readFileSync(path.join(profile.downloads, exported()[0] ?? ''), 'utf8')).toBe(toBookmarksHtml(byId(data).pages.filter((p) => p !== gone)));

  await chooseBackup(options, makeLibrary(5));
  await expect(options.getByText('Restoring replaces your library, which holds 9 pages, 72 highlights and notes and 9 collections.', { exact: false })).toBeVisible();
  await release();
  await options.getByRole('button', { name: 'Back up and replace my library' }).click();
  await expect(options.getByText(/^Restored 5 pages/)).toBeVisible();
});

test('takes no second backup while the first is being checked, and another after a bad one', async ({ context }) => {
  const options = await open(context, 'options.html');
  const field = options.getByLabel('Backup file to restore');
  const release = await holdFiles(options);
  await field.setInputFiles({ name: 'bad.gz', mimeType: 'application/gzip', buffer: Buffer.from('not a backup') });
  await expect(options.getByText('Checking the backup...')).toBeVisible();
  await expect(field).toBeDisabled();
  await release();
  await expect(options.getByRole('alert').filter({ hasText: 'Your library was not changed.' })).toBeVisible();
  await expect(field).toBeEnabled();
  await chooseBackup(options, makeLibrary(5));
  await expect(options.getByText(/^It holds 5 pages/)).toBeVisible();
  await expect(field).toBeEnabled();
});

test('takes no other backup until the restore has finished', async ({ context }) => {
  await savePage(context, 'https://example.com/mine');
  const options = await open(context, 'options.html');
  const field = options.getByLabel('Backup file to restore');
  await chooseBackup(options, makeLibrary(20_000));
  await options.getByRole('button', { name: 'Back up and replace my library' }).click();
  await expect(field).toBeDisabled();
  await expect(options.getByText(/^Restored 20,000 pages/)).toBeVisible({ timeout: 40_000 });
  await expect(field).toBeEnabled();
});

test('a page saved while the restore question is open is not lost', async ({ context }) => {
  const options = await open(context, 'options.html');
  await chooseBackup(options, makeLibrary(5));
  await expect(options.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
  await savePage(context, 'https://example.com/mine');
  await options.bringToFront();
  await options.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(options.getByText(/^Nothing was restored, because your library changed/)).toBeVisible();
  const library = await open(context, 'library.html');
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
});

test('a failed safety backup stops the restore, and the library page warns', async ({ context, profile }) => {
  await savePage(context, 'https://example.com/mine');
  fs.writeFileSync(`${profile.downloads}/ineedaname-backups`, 'a file where the folder should be');
  const options = await open(context, 'options.html');
  await chooseBackup(options, makeLibrary(5));
  await options.getByRole('button', { name: 'Back up and replace my library' }).click();
  await expect(options.getByText(/^Nothing was restored/)).toBeVisible();
  const library = await open(context, 'library.html');
  await expect(library.getByText('1 item', { exact: true })).toBeVisible();
  await expect(library.getByRole('alert').filter({ hasText: "The last backup didn't work" })).toBeVisible();
  fs.rmSync(`${profile.downloads}/ineedaname-backups`);
  await library.getByRole('button', { name: 'Try a backup now' }).click();
  await expect(library.getByText(/^Last backup: /)).toBeVisible();
  await expect(library.getByText("The last backup didn't work")).toBeHidden();
});

test('a restore that fails partway leaves a full-size library as it was', async ({ context, profile }) => {
  test.setTimeout(150_000);
  const data = makeLibrary(60_000);
  await restore(context, data);
  const options = await context.newPage();
  await options.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    let calls = 0;
    IDBObjectStore.prototype.put = function (...args: [unknown, IDBValidKey?]) {
      if (this.name === 'pages' && ++calls > 30_000) throw new DOMException('No space', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await options.goto(url('options.html'));
  await chooseBackup(options, makeLibrary(40_000, 0, 99));
  await options.getByRole('button', { name: 'Back up and replace my library' }).click();
  await expect(options.getByText(/Your library is as it was before/)).toBeVisible({ timeout: 60_000 });
  await options.getByRole('button', { name: 'Back up now' }).click();
  await expect.poll(() => backupFiles(profile).filter((f) => f.includes('manual')).length, { timeout: 40_000 }).toBe(1);
  const after = await read(backupFiles(profile).find((f) => f.includes('manual')) ?? '');
  expect(JSON.stringify(byId(after).pages) === JSON.stringify(byId(data).pages)).toBe(true);
});
