import type { Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { openBackup } from '../../src/backup/format';
import { blankPageDetails } from '../../src/store/upgrade';
import { batches } from '../../src/store/library';
import { makeFullLibrary, makeLibrary } from '../support/generate';
import { BUILD, backupFiles, expect, launch, newProfile, open, test as base, url, type Profile } from './fixtures';

// A profile only: each test starts the browser itself, first without the real extension.
const test = base.extend<{ old: Profile }>({
  // eslint-disable-next-line no-empty-pattern
  old: async ({}, use) => {
    const profile = newProfile();
    await use(profile);
    fs.rmSync(profile.dir, { recursive: true, force: true });
  },
});

/** An extension with the same ID and no code of its own, for reaching the database without opening it as the real one does. */
function emptyExtension(profile: Profile): string {
  const dir = path.join(profile.dir, 'empty-extension');
  fs.mkdirSync(dir, { recursive: true });
  const { key } = JSON.parse(fs.readFileSync(path.join(BUILD, 'manifest.json'), 'utf8')) as { key: string };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'empty', version: '1', key }));
  fs.writeFileSync(path.join(dir, 'offscreen.html'), '<!doctype html>');
  return dir;
}

/** Fills the database as version 1 of the extension did. Dexie multiplies its version numbers by 10. */
async function writeVersion1(profile: Profile, pages: number, broken: boolean) {
  const context = await launch(profile, emptyExtension(profile));
  const page = await context.newPage();
  await page.goto(url('offscreen.html'));
  const [sample] = makeLibrary(1).pages;
  if (!sample) throw new Error('empty');
  const newer = Object.keys(blankPageDetails());
  const old = Object.fromEntries(Object.entries(sample).filter(([k]) => !newer.includes(k)));
  old.stamps = Object.fromEntries(Object.entries(sample.stamps).filter(([k]) => !newer.includes(k)));
  await page.evaluate(async ({ old, pages, broken }) => {
    const request = indexedDB.open('library', 10);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('pages', { keyPath: 'key' });
      store.createIndex('inbox', 'inbox');
      store.createIndex('savedAt', 'savedAt');
      request.result.createObjectStore('annotations', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
      request.result.createObjectStore('collections', { keyPath: 'id' });
      request.result.createObjectStore('meta', { keyPath: 'name' });
    };
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const tx = request.result.transaction('pages', 'readwrite');
    for (let i = 0; i < pages; i++) {
      const key = `site.example/${String(i).padStart(6, '0')}`;
      tx.objectStore('pages').put({ ...old, key, url: `https://${key}`, title: `Page ${i}` });
    }
    // Sorts last, so that the upgrade fails after changing all the others.
    if (broken) tx.objectStore('pages').put({ ...old, key: 'z', stamps: {} });
    await new Promise((done, fail) => { tx.oncomplete = done; tx.onabort = fail; });
    request.result.close();
  }, { old, pages, broken });
  await context.close();
}

test('a full-size library from version 1 is upgraded completely', async ({ old: profile }) => {
  test.setTimeout(120_000);
  await writeVersion1(profile, 60_000, false);
  const context = await launch(profile);
  const library = await open(context, 'library.html');
  await expect(library.getByText('60,000 items')).toBeVisible({ timeout: 40_000 });
  await library.getByRole('button', { name: 'Back up now' }).click();
  await expect(library.getByText(/^Last backup: /)).toBeVisible({ timeout: 40_000 });
  await context.close();
  const [file] = backupFiles(profile);
  const { pages } = (await openBackup(new Blob([fs.readFileSync(file ?? '')]))).data;
  expect(pages).toHaveLength(60_000);
  expect(pages.every((p, i) => p.title === `Page ${i}` && p.authors.length === 0 && p.stamps.authors === p.stamps.title)).toBe(true);
});

test('an upgrade that cannot finish leaves the old library as it was', async ({ old: profile }) => {
  test.setTimeout(120_000);
  await writeVersion1(profile, 60_000, true);
  const context = await launch(profile);
  const library = await open(context, 'library.html');
  // The whole message: "Opening your library..." shows while the upgrade is still running.
  await expect(library.getByText('Something went wrong while opening your library.', { exact: false })).toBeVisible({ timeout: 40_000 });
  await context.close();
  const again = await launch(profile, emptyExtension(profile));
  const page = await again.newPage();
  await page.goto(url('offscreen.html'));
  const found = await page.evaluate(async () => {
    const [info] = await indexedDB.databases();
    const request = indexedDB.open('library');
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const all = request.result.transaction('pages').objectStore('pages').getAll();
    await new Promise((done, fail) => { all.onsuccess = done; all.onerror = fail; });
    return { version: info?.version, pages: all.result.length, changed: all.result.filter((p: object) => 'authors' in p).length };
  });
  await again.close();
  expect(found).toEqual({ version: 10, pages: 60_001, changed: 0 });
});

/** Opens the database in a page of the empty extension, which leaves its version alone. */
async function inDatabase<T>(profile: Profile, work: (page: Page) => Promise<T>): Promise<T> {
  const context = await launch(profile, emptyExtension(profile));
  const page = await context.newPage();
  await page.goto(url('offscreen.html'));
  const result = await work(page);
  await context.close();
  return result;
}

test('a full-size library from version 2 gains its search text completely, or stays as it was', async ({ old: profile }) => {
  test.setTimeout(120_000);
  const { pages, annotations } = makeFullLibrary();
  // Sorts last, so that the upgrade fails after writing the search text of all the others.
  const damaged = { ...annotations[0], id: 'damaged', pageKey: '~', quote: { toString: null, valueOf: null } };
  // Files, as this is too much to hand to the page in one piece.
  const files = [
    ...[...batches(pages)].map((rows) => ({ store: 'pages', rows })),
    ...[...batches(annotations)].map((rows) => ({ store: 'annotations', rows })),
    { store: 'annotations', rows: [damaged] },
  ];
  files.forEach((file, i) => fs.writeFileSync(path.join(emptyExtension(profile), `${i}.json`), JSON.stringify(file)));
  await inDatabase(profile, (page) => page.evaluate(async (count) => {
    const request = indexedDB.open('library', 20);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('pages', { keyPath: 'key' });
      store.createIndex('inbox', 'inbox');
      store.createIndex('savedAt', 'savedAt');
      request.result.createObjectStore('annotations', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
      request.result.createObjectStore('collections', { keyPath: 'id' });
      request.result.createObjectStore('meta', { keyPath: 'name' });
    };
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const read = async (i: number) => (await (await fetch(`${i}.json`)).json()) as { store: string; rows: object[] };
    let next = read(0);
    for (let i = 0; i < count; i++) {
      const { store, rows } = await next;
      // Read the next file while this one is written.
      if (i + 1 < count) next = read(i + 1);
      const tx = request.result.transaction(store, 'readwrite');
      for (const row of rows) tx.objectStore(store).put(row);
      await new Promise((done, fail) => { tx.oncomplete = done; tx.onabort = fail; });
    }
    request.result.close();
  }, files.length));

  const context = await launch(profile);
  const library = await open(context, 'library.html');
  await expect(library.getByText('Something went wrong while opening your library.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await context.close();

  const unchanged = await inDatabase(profile, (page) => page.evaluate(async () => {
    const [info] = await indexedDB.databases();
    const request = indexedDB.open('library');
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const db = request.result;
    const tx = db.transaction('annotations', 'readwrite');
    const count = tx.objectStore('annotations').count();
    tx.objectStore('annotations').delete('damaged');
    await new Promise((done, fail) => { tx.oncomplete = done; tx.onabort = fail; });
    const stores = [...db.objectStoreNames];
    db.close();
    return { version: info?.version, stores, annotations: count.result };
  }));
  expect(unchanged).toEqual({ version: 20, stores: ['annotations', 'collections', 'meta', 'pages'], annotations: annotations.length + 1 });

  const again = await launch(profile);
  const started = Date.now();
  await expect((await open(again, 'library.html')).getByText('60,000 items')).toBeVisible({ timeout: 30_000 });
  console.log(`Upgraded and opened in ${Date.now() - started} ms`);
  await again.close();

  const rows = await inDatabase(profile, (page) => page.evaluate(async () => {
    const request = indexedDB.open('library');
    await new Promise((done, fail) => { request.onsuccess = done; request.onerror = fail; });
    const all = request.result.transaction('searchText').objectStore('searchText').getAll();
    await new Promise((done, fail) => { all.onsuccess = done; all.onerror = fail; });
    return (all.result as { key: string; count: number; text: string }[]).map((r) => [r.key, r.count, r.text.length] as const);
  }));
  const expected = new Map<string, [count: number, length: number]>();
  for (const a of annotations) {
    const [count, length] = expected.get(a.pageKey) ?? [0, -1];
    // Its quote, its note, the line end between them, and the one before the next highlight.
    expected.set(a.pageKey, [count + 1, length + a.quote.length + a.note.length + 2]);
  }
  expect(rows).toHaveLength(expected.size);
  expect(rows.filter(([key, count, length]) => count !== expected.get(key)?.[0] || length !== expected.get(key)?.[1])).toEqual([]);
});
