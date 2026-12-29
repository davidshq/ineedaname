import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeLibrary } from '../../tests/support/generate';
import type { StoredSelector } from '../highlight/selector';
import { AlreadySavedError, CannotSaveError, Library, LibraryChangedError, type ImportChanges } from './library';
import Dexie from 'dexie';
import { compareStamps, formatStamp } from './hlc';
import { DEFAULT_SETTINGS, type NewHighlight, type PageRecord, type Settings, type Snapshot } from './types';
import { blankPageDetails } from './upgrade';

const FIELDS = { url: 'https://example.com/a', title: 'A', description: '', tags: ['one'], collections: [], private: true };
let n = 0;
let now = 1_800_000_000_000;
let library: Library;

beforeEach(() => {
  library = new Library(`test-${n++}`, () => now);
});

async function page(key: string): Promise<PageRecord> {
  const found = await library.getPage(key);
  if (!found) throw new Error(`no page ${key}`);
  return found;
}

/** Compares the search text with what the stored highlights say, worked out here in another way. */
async function expectRightSearchText(of = library): Promise<void> {
  const expected: Record<string, { count: number; lines: string[]; collections: string[] }> = {};
  for (const a of (await of.snapshot()).annotations) {
    if (a.deleted !== null) continue;
    const row = (expected[a.pageKey] ??= { count: 0, lines: [], collections: [] });
    row.count++;
    row.lines.push(...a.quote.toLowerCase().split('\n'), ...a.note.toLowerCase().split('\n'));
    row.collections = [...new Set([...row.collections, ...a.collections])].sort();
    row.lines.sort();
  }
  const rows = (await of.loadList()).searchText.map((r) => [r.key, { count: r.count, lines: r.text.split('\n').sort(), collections: [...r.collections].sort() }]);
  expect(Object.fromEntries(rows)).toEqual(expected);
}

describe('saving', () => {
  it('puts a new page in the inbox with its details', async () => {
    const key = await library.savePage(FIELDS);
    expect(await page(key)).toMatchObject({ ...FIELDS, key: 'example.com/a', inbox: 1, savedAt: now });
  });

  it('refuses to save the same page twice', async () => {
    await library.savePage(FIELDS);
    await expect(library.savePage({ ...FIELDS, url: 'http://www.example.com/a/', title: 'B' })).rejects.toThrow(AlreadySavedError);
    expect((await page('example.com/a')).title).toBe('A');
  });

  it('refuses addresses that cannot be saved', async () => {
    await expect(library.savePage({ ...FIELDS, url: 'chrome://settings' })).rejects.toThrow(CannotSaveError);
  });

  it('can save a page again after it was deleted', async () => {
    const key = await library.savePage(FIELDS);
    await library.deletePage(key);
    await library.savePage({ ...FIELDS, title: 'Again' });
    expect((await page(key)).title).toBe('Again');
  });
});

describe('editing', () => {
  it('stamps only the fields that changed', async () => {
    const key = await library.savePage(FIELDS);
    const before = await page(key);
    await library.editPage(key, { title: 'New', tags: ['one'] });
    const after = await page(key);
    expect(after.title).toBe('New');
    expect(compareStamps(after.stamps.title, before.stamps.title)).toBe(1);
    expect({ ...after.stamps, title: '' }).toEqual({ ...before.stamps, title: '' });
  });

  it('does not count an edit that changes nothing', async () => {
    const key = await library.savePage(FIELDS);
    const count = await library.changeCounter();
    await library.editPage(key, { title: ' A ', tags: ['one'] });
    expect(await library.changeCounter()).toBe(count);
  });

  it('moves a page and its highlights to a new address', async () => {
    const data = makeLibrary(1, 3);
    await library.replaceAll(data, await library.changeCounter());
    const old = data.pages[0]?.key ?? '';
    const moved = await library.editPage(old, { url: 'https://example.com/moved' });
    expect(moved).toBe('example.com/moved');
    expect(await library.getPage(old)).toBeUndefined();
    expect(await library.annotationsFor(moved)).toHaveLength(3);
  });

  it('will not move a page onto another one', async () => {
    const a = await library.savePage(FIELDS);
    await library.savePage({ ...FIELDS, url: 'https://example.com/b' });
    await expect(library.editPage(a, { url: 'https://example.com/b' })).rejects.toThrow(AlreadySavedError);
    expect((await library.load()).pages).toHaveLength(2);
  });
});

describe('deleting', () => {
  it('leaves deletion records without the content', async () => {
    const data = makeLibrary(1, 2);
    await library.replaceAll(data, await library.changeCounter());
    await library.deletePage(data.pages[0]?.key ?? '');
    expect(await library.load()).toMatchObject({ pages: [], annotations: [] });
    const all = await library.snapshot();
    expect(all.pages[0]).toMatchObject({ title: '', url: '', deleted: expect.any(String) });
    expect(all.annotations).toHaveLength(2);
    expect(all.annotations.every((a) => a.deleted !== null && a.quote === '' && a.original === null)).toBe(true);
  });
});

describe('tags', () => {
  it('counts use through saves, edits and deletes', async () => {
    const a = await library.savePage({ ...FIELDS, tags: ['x', 'y', ' x '] });
    const b = await library.savePage({ ...FIELDS, url: 'https://example.com/b', tags: ['x'] });
    expect(await library.tagCounts()).toEqual([['x', 2], ['y', 1]]);
    await library.editPage(a, { tags: ['z'] });
    await library.deletePage(b);
    expect(await library.tagCounts()).toEqual([['z', 1]]);
  });
});

describe('collections', () => {
  it('reuses a name and keeps pages when a collection is deleted', async () => {
    const id = await library.createCollection('Reading');
    expect(await library.createCollection(' reading ')).toBe(id);
    const key = await library.savePage({ ...FIELDS, collections: [id] });
    await library.deleteCollection(id);
    expect(await library.listCollections()).toEqual([]);
    expect((await page(key)).collections).toEqual([]);
  });

  it('creates one collection when two windows ask at once', async () => {
    const ids = await Promise.all([library.createCollection('Same'), library.createCollection('Same')]);
    expect(ids[0]).toBe(ids[1]);
    expect(await library.listCollections()).toHaveLength(1);
  });

  it('will not rename onto another collection', async () => {
    await library.createCollection('One');
    const two = await library.createCollection('Two');
    await expect(library.renameCollection(two, 'ONE')).rejects.toThrow('already have');
  });
});

describe('collections named while saving', () => {
  const names = async () => (await library.listCollections()).map((c) => c.name);

  it('are created with the page, or found whatever their letter case', async () => {
    const known = await library.createCollection('Known');
    const key = await library.savePage({ ...FIELDS, collections: [known], newCollections: ['known', 'New'] });
    expect(await names()).toEqual(['Known', 'New']);
    const { collections, collectionDates } = await page(key);
    expect(collections).toHaveLength(2);
    expect(collections[0]).toBe(known);
    expect(collectionDates).toEqual(Object.fromEntries(collections.map((id) => [id, now])));
  });

  it('are not created when the save is refused', async () => {
    await library.savePage(FIELDS);
    await expect(library.savePage({ ...FIELDS, newCollections: ['New'] })).rejects.toThrow(AlreadySavedError);
    await expect(library.savePage({ ...FIELDS, url: 'ftp://example.com', newCollections: ['New'] })).rejects.toThrow(CannotSaveError);
    expect(await names()).toEqual([]);
  });

  it('are not created when an edit is refused, and replace the old ones when it is not', async () => {
    await library.savePage(FIELDS);
    const key = await library.savePage({ ...FIELDS, url: 'https://example.com/b', newCollections: ['Old'] });
    await expect(library.editPage(key, { url: FIELDS.url, newCollections: ['New'] })).rejects.toThrow(AlreadySavedError);
    expect(await names()).toEqual(['Old']);
    await library.editPage(key, { collections: [], newCollections: ['New'] });
    const added = (await library.listCollections()).find((c) => c.name === 'New')?.id ?? '';
    expect(await page(key)).toMatchObject({ collections: [added], collectionDates: { [added]: now } });
    await library.editPage(key, { collections: [] });
    expect((await page(key)).collections).toEqual([]);
  });

  it('join the ones the page has, when only new ones are given', async () => {
    const known = await library.createCollection('Known');
    const key = await library.savePage({ ...FIELDS, collections: [known] });
    await library.editPage(key, { newCollections: ['New'] });
    const added = (await library.listCollections()).find((c) => c.name === 'New')?.id;
    expect((await page(key)).collections).toEqual([known, added]);
  });

  it('do not bring back one that was deleted meanwhile', async () => {
    const [gone, kept] = [await library.createCollection('Gone'), await library.createCollection('Kept')];
    await library.deleteCollection(gone);
    const key = await library.savePage({ ...FIELDS, collections: [gone, kept] });
    expect(await page(key)).toMatchObject({ collections: [kept], collectionDates: { [kept]: now } });
    await library.editPage(key, { collections: [kept, gone], newCollections: ['New'] });
    const { collections, collectionDates } = await page(key);
    expect(collections).not.toContain(gone);
    expect(Object.keys(collectionDates).sort()).toEqual([...collections].sort());
    expect(await names()).toEqual(['Kept', 'New']);
  });
});

describe('nested collections', () => {
  const make = async (...names: string[]) => {
    const ids: string[] = [];
    for (const name of names) ids.push(await library.createCollection(name));
    const [a = '', b = '', c = ''] = ids;
    return { a, b, c };
  };
  const parentsNow = async () => Object.fromEntries((await library.listCollections()).map((c) => [c.name, c.parent]));

  it('move inside another and back out', async () => {
    const { a, b } = await make('A', 'B');
    await library.moveCollection(b, a);
    expect(await parentsNow()).toEqual({ A: null, B: a });
    await library.renameCollection(b, 'B2');
    expect(await parentsNow()).toEqual({ A: null, B2: a });
    await library.moveCollection(b, null);
    expect(await parentsNow()).toEqual({ A: null, B2: null });
  });

  it('refuse to go inside themselves or what they contain', async () => {
    const { a, b, c } = await make('A', 'B', 'C');
    await library.moveCollection(b, a);
    await library.moveCollection(c, b);
    for (const inside of [a, b, c]) await expect(library.moveCollection(a, inside)).rejects.toThrow("can't go inside");
    await expect(library.moveCollection(a, 'gone')).rejects.toThrow('no longer exists');
    expect(await parentsNow()).toEqual({ A: null, B: a, C: b });
  });

  it('move up when the one around them is deleted, and highlights leave it', async () => {
    const { a, b, c } = await make('A', 'B', 'C');
    await library.moveCollection(b, a);
    await library.moveCollection(c, b);
    const data = makeLibrary(1, 2);
    const [first] = data.annotations;
    if (!first) throw new Error('empty');
    first.collections = [b, c];
    data.collections = await library.listCollections();
    await library.replaceAll(data, await library.changeCounter());
    await library.deleteCollection(b);
    expect(await parentsNow()).toEqual({ A: null, C: a });
    expect((await library.annotationsFor(first.pageKey)).map((x) => x.collections)).toEqual([[c], []]);
  });

  it('can be deleted out of a stored loop', async () => {
    const { a, b } = await make('A', 'B');
    const data = { ...makeLibrary(0), collections: await library.listCollections() };
    for (const c of data.collections) c.parent = c.id === a ? b : a;
    await library.replaceAll(data, await library.changeCounter());
    await library.deleteCollection(a);
    expect(await parentsNow()).toEqual({ B: null });
  });

  it('remember when a page was added, and forget it when the page is taken out', async () => {
    const { a, b } = await make('A', 'B');
    const start = now;
    const key = await library.savePage({ ...FIELDS, collections: [a] });
    now += 5000;
    await library.editPage(key, { collections: [a, b] });
    expect((await page(key)).collectionDates).toEqual({ [a]: start, [b]: start + 5000 });
    await library.editPage(key, { collections: [b] });
    expect((await page(key)).collectionDates).toEqual({ [b]: start + 5000 });
  });
});

describe('a library from before version 2', () => {
  it('keeps every value and gains empty fields with the oldest stamp', async () => {
    const [older, newer] = [formatStamp(1000, 0, 'x'), formatStamp(2000, 0, 'x')];
    const old = {
      page: { key: 'e.com', url: 'https://e.com', title: 'T', description: 'D', tags: ['t'], collections: ['c'], private: true, inbox: 0, savedAt: 5, stamps: { url: newer, title: older }, deleted: null },
      annotation: { id: 'a', pageKey: 'e.com', quote: 'q', stamps: { quote: older }, deleted: null },
      collection: { id: 'c', name: 'C', stamps: { name: older }, deleted: null },
    };
    const name = `old-${n++}`;
    const db = new Dexie(name);
    db.version(1).stores({ pages: 'key, inbox, savedAt', annotations: 'id, pageKey', collections: 'id', meta: 'name' });
    await db.table('pages').add(old.page);
    await db.table('annotations').add(old.annotation);
    await db.table('collections').add(old.collection);
    await db.table('meta').add({ name: 'changes', value: 7 });
    db.close();

    const all = await new Library(name).snapshot();
    const blanks = blankPageDetails();
    const stamps = Object.fromEntries(Object.keys(blanks).map((k) => [k, older]));
    expect(all.pages).toEqual([{ ...old.page, ...blanks, stamps: { ...old.page.stamps, ...stamps } }]);
    expect(all.annotations).toEqual([{ ...old.annotation, collections: [], stamps: { quote: older, collections: older } }]);
    expect(all.collections).toEqual([{ ...old.collection, parent: null, stamps: { name: older, parent: older } }]);
    expect(all.change).toBe(7);
  });
});

describe('reading in batches', () => {
  async function readAll(size: number) {
    const all: Snapshot = { pages: [], annotations: [], collections: [], settings: DEFAULT_SETTINGS };
    const change = await library.readInBatches(({ pages = [], annotations = [], collections = [], settings }) => {
      expect(Math.max(pages.length, annotations.length, collections.length)).toBeLessThanOrEqual(size);
      all.pages.push(...pages);
      all.annotations.push(...annotations);
      all.collections.push(...collections);
      if (settings) all.settings = settings;
    }, size);
    return { ...all, change };
  }

  it('gives the same as reading at once, deletion records included, wherever the batches end', async () => {
    expect(await readAll(5)).toEqual(await library.snapshot());
    await library.replaceAll({ ...makeLibrary(12, 30), settings: { privateByDefault: false, autoBackup: false, blockedSites: ['example.com'] } }, 0);
    const [first] = (await library.snapshot()).pages;
    await library.deletePage(first?.key ?? '');
    const expected = await library.snapshot();
    expect(expected.pages.filter((p) => p.deleted !== null)).toHaveLength(1);
    for (const size of [1, 5, 6, 12, 100]) expect(await readAll(size)).toEqual(expected);
  });

  it('stops when the library changes in between', async () => {
    await library.replaceAll(makeLibrary(12, 30), 0);
    let saved: Promise<string> | undefined;
    await expect(library.readInBatches(({ pages }) => { if (pages) saved ??= library.savePage(FIELDS); }, 5)).rejects.toThrow(LibraryChangedError);
    await saved;
  });
});

describe('stamps', () => {
  /** Fields whose stamp differs between two versions of a record. */
  const restamped = (before: { stamps: object } | undefined, after: { stamps: object } | undefined) => {
    const old = new Map(Object.entries(before?.stamps ?? {}));
    return Object.entries(after?.stamps ?? {}).filter(([f, stamp]) => old.get(f) !== stamp).map(([f]) => f);
  };

  it('change only for the field that changed, on collections and highlights', async () => {
    const outer = await library.createCollection('Outer');
    const id = await library.createCollection('A');
    const data = makeLibrary(1, 1);
    data.annotations.forEach((a) => { a.collections = [outer]; });
    data.collections = await library.listCollections();
    await library.replaceAll(data, await library.changeCounter());
    const collection = async () => (await library.snapshot()).collections.find((c) => c.id === id);
    const highlight = async () => (await library.snapshot()).annotations[0];

    const made = await collection();
    await library.renameCollection(id, 'B');
    const renamed = await collection();
    expect(restamped(made, renamed)).toEqual(['name']);
    await library.moveCollection(id, outer);
    const inside = await collection();
    expect(restamped(renamed, inside)).toEqual(['parent']);

    const placed = await highlight();
    await library.editPage(placed?.pageKey ?? '', { url: 'https://example.com/moved' });
    const moved = await highlight();
    expect(restamped(placed, moved)).toEqual(['pageKey']);

    await library.deleteCollection(outer);
    expect(restamped(inside, await collection())).toEqual(['parent']);
    expect(restamped(moved, await highlight())).toEqual(['collections']);
  });
});

describe('imports and restores', () => {
  const plan = (basedOn: number, over: Partial<ImportChanges> = {}): ImportChanges => ({
    basedOn, newPages: [], changedPages: [], newAnnotations: [], changedAnnotations: [], newCollections: [], changedCollections: [], ...over,
  });

  it('refuses a plan made before the library changed, and writes nothing', async () => {
    const basedOn = await library.changeCounter();
    await library.savePage(FIELDS);
    const fields = { ...FIELDS, ...blankPageDetails(), url: 'https://example.com/new', inbox: 0 as const, savedAt: null };
    await expect(library.applyImport(plan(basedOn, { newPages: [{ key: 'example.com/new', fields }] }))).rejects.toThrow(LibraryChangedError);
    expect((await library.load()).pages).toHaveLength(1);
  });

  it('writes nothing when any part of an import fails', async () => {
    const fields = { ...FIELDS, ...blankPageDetails(), inbox: 0 as const, savedAt: null };
    const bad = plan(await library.changeCounter(), {
      newPages: [{ key: 'example.com/a', fields }],
      changedPages: [{ key: 'missing', changes: { title: 'x' } }],
      newCollections: [{ id: 'c', name: 'C', parent: null }],
    });
    await expect(library.applyImport(bad)).rejects.toThrow(LibraryChangedError);
    expect(await library.snapshot()).toMatchObject({ pages: [], collections: [], change: 0 });
    expect(await library.tagCounts()).toEqual([]);
  });

  it('replaces everything, and later changes count as newer', async () => {
    await library.savePage(FIELDS);
    const data = makeLibrary(50, 20);
    const ahead = data.pages[0];
    if (!ahead) throw new Error('empty');
    ahead.stamps.title = `${String(now + 60_000).padStart(15, '0')}-0000-other`;
    await library.replaceAll(data, await library.changeCounter());
    const { change, ...restored } = await library.snapshot();
    const sorted = (rows: { key: string }[]) => [...rows].sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(sorted(restored.pages)).toEqual(sorted(data.pages));
    expect(change).toBe(2);
    await library.editPage(ahead.key, { title: 'later' });
    expect(compareStamps((await page(ahead.key)).stamps.title, ahead.stamps.title)).toBe(1);
  });

  it('restores a backup made while the clock was years ahead, and later changes still count as newer', async () => {
    const data = makeLibrary(3);
    const ahead = data.pages[0];
    if (!ahead) throw new Error('empty');
    ahead.stamps.title = formatStamp(now + 2 * 365 * 24 * 3600 * 1000, 7, 'other');
    await library.replaceAll(data, await library.changeCounter());
    expect((await page(ahead.key)).stamps.title).toBe(ahead.stamps.title);
    for (const title of ['later', 'later still']) {
      const before = (await page(ahead.key)).stamps.title;
      await library.editPage(ahead.key, { title });
      expect(compareStamps((await page(ahead.key)).stamps.title, before)).toBe(1);
    }
  });

  it('refuses to replace a library that changed since it was looked at', async () => {
    const basedOn = await library.changeCounter();
    const key = await library.savePage(FIELDS);
    await expect(library.replaceAll(makeLibrary(3), basedOn)).rejects.toThrow(LibraryChangedError);
    expect((await library.load()).pages.map((p) => p.key)).toEqual([key]);
  });
});

describe('search text', () => {
  const texts = async () => Object.fromEntries((await library.loadList()).searchText.map((r) => [r.key, r]));
  const highlight = (pageKey: string, quote: string, collections: string[] = []) => ({
    pageKey, quote, note: '', color: null, createdAt: null, updatedAt: null, selector: null, source: 'test', original: null, collections,
  });
  const importing = async (over: Partial<ImportChanges>) => library.applyImport({
    basedOn: await library.changeCounter(), newPages: [], changedPages: [], newAnnotations: [], changedAnnotations: [], newCollections: [], changedCollections: [], ...over,
  });
  const [A, B] = ['example.com/a', 'example.com/b'];

  beforeEach(async () => {
    await library.savePage(FIELDS);
    await library.savePage({ ...FIELDS, url: 'https://example.com/b' });
    await importing({
      newCollections: [{ id: 'c', name: 'C', parent: null }, { id: 'd', name: 'D', parent: null }],
      newAnnotations: [
        { id: '1', fields: { ...highlight(A, 'First WORDS', ['c']), note: 'My Note' } },
        { id: '2', fields: highlight(A, 'Second', ['c', 'd']) },
        { id: '3', fields: highlight(B, 'Other') },
      ],
    });
  });

  it('is written by an import', async () => {
    expect(await texts()).toEqual({
      [A]: { key: A, count: 2, text: 'first words\nmy note\nsecond\n', collections: ['c', 'd'] },
      [B]: { key: B, count: 1, text: 'other\n', collections: [] },
    });
    await expectRightSearchText();
  });

  it('includes what a later import adds', async () => {
    await importing({ newAnnotations: [{ id: '4', fields: highlight(B, 'Later') }], changedAnnotations: [{ id: '3', changes: { collections: ['d'] } }] });
    expect((await texts())[B]).toMatchObject({ count: 2, text: 'other\n\nlater\n', collections: ['d'] });
    await expectRightSearchText();
  });

  it('moves with a page', async () => {
    const moved = await library.editPage(A, { url: 'https://example.com/moved' });
    expect(Object.keys(await texts()).sort()).toEqual([B, moved]);
    await expectRightSearchText();
  });

  it('goes with a deleted page, and comes back with what is imported again', async () => {
    await library.deletePage(A);
    expect(Object.keys(await texts())).toEqual([B]);
    await expectRightSearchText();
    await importing({ newAnnotations: [{ id: '1', fields: highlight(A, 'Again') }] });
    expect((await texts())[A]).toMatchObject({ count: 1, text: 'again\n' });
    await expectRightSearchText();
  });

  it('forgets a deleted collection', async () => {
    await library.deleteCollection('c');
    expect((await texts())[A]?.collections).toEqual(['d']);
    await expectRightSearchText();
  });

  it('is replaced by a restore, also for a page whose highlights are far apart', async () => {
    const data = makeLibrary(40, 5200);
    // As in a backup of real highlights, whose ids are in no order.
    data.annotations.forEach((a, i) => (a.pageKey = data.pages[i % 7]?.key ?? ''));
    const [first] = data.annotations;
    if (!first) throw new Error('empty');
    first.deleted = first.stamps.quote;
    await library.replaceAll(data, await library.changeCounter());
    expect((await library.loadList()).searchText.map((r) => r.count).sort()).toEqual([742, 742, 743, 743, 743, 743, 743]);
    await expectRightSearchText();
  });

  it('is given for one page, with the page', async () => {
    expect(await library.listEntry(B)).toMatchObject({ page: { key: B }, searchText: { count: 1 } });
    await library.deletePage(B);
    expect(await library.listEntry(B)).toEqual({ page: undefined, searchText: undefined });
    expect((await library.loadList()).pages.map((p) => p.key)).toEqual([A]);
  });

  it('is loaded with the pages and the change counter, and counts what is not deleted', async () => {
    await library.deletePage(B);
    const [list, all] = [await library.loadList(), await library.load()];
    expect({ pages: list.pages, collections: list.collections, change: list.change }).toEqual({ pages: all.pages, collections: all.collections, change: all.change });
    expect(list.change).toBe(4);
    expect(list.searchText.reduce((n, r) => n + r.count, 0)).toBe(all.annotations.length);
  });

  it('stays as it was when a change fails', async () => {
    const before = await texts();
    const bad = importing({ newAnnotations: [{ id: '4', fields: highlight(B, 'Later') }], changedAnnotations: [{ id: 'missing', changes: { collections: [] } }] });
    await expect(bad).rejects.toThrow(LibraryChangedError);
    expect(await texts()).toEqual(before);
  });

  it('is made for a library from before version 3', async () => {
    const data = makeLibrary(20, 100);
    const name = `old-${n++}`;
    const db = new Dexie(name);
    db.version(2).stores({ pages: 'key, inbox, savedAt', annotations: 'id, pageKey', collections: 'id', meta: 'name' });
    await db.table('pages').bulkAdd(data.pages);
    await db.table('annotations').bulkAdd(data.annotations);
    db.close();
    const upgraded = new Library(name);
    expect((await upgraded.loadList()).searchText).toHaveLength(13);
    await expectRightSearchText(upgraded);
  });

  it('is left as it is, with all else, in a library from version 3', async () => {
    const name = `old-${n++}`;
    const db = new Dexie(name);
    db.version(3).stores({ pages: 'key, inbox, savedAt', annotations: 'id, pageKey', collections: 'id', meta: 'name', searchText: 'key' });
    const data = makeLibrary(20, 100);
    await db.table('pages').bulkAdd(data.pages);
    await db.table('annotations').bulkAdd(data.annotations);
    await db.table('searchText').add({ key: 'as it was', count: 1, text: 'words', collections: [] });
    const read = (from: Dexie) => Promise.all(['pages', 'annotations', 'collections', 'meta', 'searchText'].map((t) => from.table(t).toArray()));
    const before = await read(db);
    db.close();
    const upgraded = new Library(name);
    expect(await upgraded.visit('any')).toBeUndefined();
    upgraded.close();
    const after = new Dexie(name);
    await after.open();
    expect(after.verno).toBe(4);
    expect(await read(after)).toEqual(before);
    after.close();
  });
});

describe('settings', () => {
  it('have the default for one that an earlier version did not store', async () => {
    const stored = { privateByDefault: false } as Settings;
    await library.replaceAll({ pages: [], annotations: [], collections: [], settings: stored }, 0);
    expect(await library.settings()).toEqual({ ...DEFAULT_SETTINGS, privateByDefault: false });
  });
});

describe('blocked sites', () => {
  it('are kept when two are changed at once, and with the other settings', async () => {
    await library.blockSite('a.example');
    await Promise.all([library.blockSite('b.example'), library.unblockSites(['a.example']), library.blockSite('c.example'), library.updateSettings({ autoBackup: false })]);
    await library.blockSite('c.example');
    expect(await library.settings()).toEqual({ privateByDefault: true, autoBackup: false, blockedSites: ['b.example', 'c.example'] });
  });
});

describe('highlights made on a page', () => {
  const selector = (start: number): StoredSelector => [
    { type: 'TextQuoteSelector', exact: 'Some words', prefix: 'before ', suffix: ' after' },
    { type: 'TextPositionSelector', start, end: start + 9 },
  ];
  const made = (over: Partial<NewHighlight> = {}): NewHighlight => ({ url: 'https://example.com/a', title: 'Tab title', quote: 'Some words', selector: selector(5), ...over });

  it('save the page to the inbox with the highlight', async () => {
    await library.updateSettings({ privateByDefault: false });
    const { key, id, savedPage } = await library.addHighlight(made());
    expect(savedPage).toBe(true);
    expect(await page(key)).toMatchObject({ url: 'https://example.com/a', title: 'Tab title', inbox: 1, private: false, savedAt: now });
    expect(await library.annotationsFor(key)).toMatchObject([{ id, quote: 'Some words', selector: selector(5), createdAt: now, source: 'ineedaname' }]);
    await expectRightSearchText();
  });

  it('leave a saved page as it is, also when it is read', async () => {
    const key = await library.savePage(FIELDS);
    await library.editPage(key, { inbox: 0 });
    const before = await page(key);
    expect((await library.addHighlight(made())).savedPage).toBe(false);
    expect(await page(key)).toEqual(before);
    await expectRightSearchText();
  });

  it('save neither the page nor the highlight when storing one fails', async () => {
    const before = await library.snapshot();
    const broken = made({ selector: [...selector(5), () => 0] as unknown as StoredSelector });
    await expect(library.addHighlight(broken)).rejects.toThrow();
    await expect(library.addHighlight(made({ url: 'chrome://settings' }))).rejects.toThrow(CannotSaveError);
    await expect(library.addHighlight(made({ quote: ' ' }))).rejects.toThrow('no text');
    expect(await library.snapshot()).toEqual(before);
  });

  it('are made once when asked twice, also at the same moment, but not when the place differs', async () => {
    const [a, b] = await Promise.all([library.addHighlight(made()), library.addHighlight(made())]);
    expect(a.id).toBe(b.id);
    await library.addHighlight(made({ selector: selector(50) }));
    expect(await library.annotationsFor(a.key)).toHaveLength(2);
  });

  it('can be removed, which leaves the page and no content', async () => {
    const { key, id } = await library.addHighlight(made());
    await library.removeHighlight('example.com/other', id);
    expect(await library.annotationsFor(key)).toHaveLength(1);
    await library.removeHighlight(key, id);
    expect(await library.annotationsFor(key)).toEqual([]);
    expect(await page(key)).toBeDefined();
    expect((await library.snapshot()).annotations).toMatchObject([{ id, quote: '', selector: null, original: { removed: true } }]);
    expect((await library.load()).removedHighlights).toEqual(new Set([id]));
    await expectRightSearchText();
  });

  it('are not marked as removed by themselves when their page is deleted', async () => {
    const { key, id } = await library.addHighlight(made());
    await library.removeHighlight(key, id);
    await library.deletePage(key);
    expect((await library.load()).removedHighlights.size).toBe(0);
  });

  it('get a place once, without looking edited', async () => {
    const plain = { pageKey: 'example.com/a', quote: 'q', note: 'n', color: null, createdAt: 1, updatedAt: 2, source: 'diigo', original: null, collections: [] };
    const key = await library.savePage(FIELDS);
    const theirs = { quote: 'x', descriptor: {} };
    await library.applyImport({
      basedOn: await library.changeCounter(), newPages: [], changedPages: [], changedAnnotations: [], newCollections: [], changedCollections: [],
      newAnnotations: [{ id: 'none', fields: { ...plain, selector: null } }, { id: 'memex', fields: { ...plain, selector: theirs } }],
    });
    for (const id of ['none', 'memex']) for (const at of [1, 2]) await library.setSelector(key, id, selector(at));
    const found = Object.fromEntries((await library.annotationsFor(key)).map((a) => [a.id, a]));
    expect(found.none).toMatchObject({ ...plain, selector: selector(1) });
    expect(found.memex).toMatchObject({ ...plain, selector: theirs });
  });
});

describe('what still needs backing up', () => {
  it('tracks the oldest unsaved change', async () => {
    const start = now;
    expect(await library.unsavedSince()).toBeNull();
    await library.savePage(FIELDS);
    now += 1000;
    await library.editPage('example.com/a', { title: 'x' });
    expect(await library.unsavedSince()).toBe(start);
    await library.recordBackupSuccess({ change: 1, startedAt: now, path: '/b' });
    expect(await library.unsavedSince()).toBe(now);
    await library.recordBackupSuccess({ change: 2, startedAt: now, path: '/b' });
    expect(await library.unsavedSince()).toBeNull();
  });
});
