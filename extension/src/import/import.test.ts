import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { toBookmarksHtml } from '../backup/bookmarks-html';
import { Library } from '../store/library';
import { readBookmarks } from './bookmarks';
import { readMemex } from './memex';
import { planImport, type ImportEntry, type ImportFile } from './plan';
import { readImportFile } from './read';
import { htmlToText } from './text';

const HEAD = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<TITLE>B</TITLE><H1>B</H1>\n';
const DIIGO = `${HEAD}<DL><p>
<DT><A HREF="http://example.com/a?x=1&y=2" LAST_VISIT="1700000001" ADD_DATE="1700000000" PRIVATE="1" TAGS="one,two words">A &amp; B</A>
<DD>First line
second line
<DT><A HREF="https://example.com/b" LAST_VISIT="1" ADD_DATE="1222032949" PRIVATE="0" TAGS="no_tag">The <INPUT> element</A>
<DT><A HREF="https://example.com/c?q="quoted"&z=1" LAST_VISIT="1" ADD_DATE="1222032950" PRIVATE="0" TAGS="x">C</A>
<DT><A HREF="javascript:void(0)" ADD_DATE="0" PRIVATE="0" TAGS="no_tag">Bookmarklet</A>
<DT><A HREF="" ADD_DATE="1" PRIVATE="0" TAGS="">Blank</A>
</DL><p>`;

const CHROME = `${HEAD}<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://example.com/bar" ADD_DATE="1700000000" ICON="data:image/png;base64,AA==">Bar</A>
        <DT><H3 ADD_DATE="1">Food &amp; drink</H3>
        <DL><p>
            <DT><A HREF="https://example.com/food">Food</A>
            <DT><H3>Bread</H3>
            <DL><p>
                <DT><A HREF="https://example.com/bread">Bread</A>
            </DL><p>
            <DT><A HREF="https://example.com/food2">Food 2</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://example.com/other">Other</A>
</DL><p>`;

const annotation = (id: string, over: object = {}) => ({
  id, quote: '<p>Hello <strong>there</strong></p><p>world&nbsp;&amp; all</p>', note: '', color: 'one',
  created: '2024-01-02T00:00:00.000Z', edited: null, selector: { quote: 'x', descriptor: { content: [1] } }, ...over,
});
const memex = (pages: object[]) => ({ format: 'memex-v1-export', version: 1, pages });
const MEMEX = memex([
  { url: 'https://www.example.com/b', title: 'B from Memex', description: 'D', saved: '2008-09-21T00:00:00Z', bookmarked: '2007-01-01T00:00:00Z', tags: ['m'], spaces: ['My Space'], annotations: [annotation('1'), annotation('2', { note: 'plain a < b' })] },
  { url: 'https://example.com/undated', title: 'U', description: null, saved: null, bookmarked: null, tags: [], spaces: [], annotations: [] },
]);

/** The same library as MEMEX, extracted with everything that version 2 adds. */
const FULL = {
  format: 'memex-v1-export', version: 2,
  collections: [{ name: 'My Space', parent: 'Outer' }, { name: 'Outer', parent: null }, { name: 'Only highlights', parent: null }],
  pages: [
    {
      ...MEMEX.pages[0], id: 'x', sources: ['edge'], authors: ['Zed First', 'Amy Second'], publication: 'The Paper',
      published: '2006-05-04T12:00:00Z', accessed: '2007-02-01T00:00:00Z', preview: 'https://example.com/i.png',
      spacesAdded: { 'My Space': '2007-01-05T00:00:00Z' },
      annotations: [annotation('1', { spaces: ['Only highlights'] }), annotation('2', { note: 'plain a < b' })],
    },
    { ...MEMEX.pages[1], preview: 'javascript:alert(1)', text: 'words', mystery: 3, annotations: [] },
  ],
};

let n = 0;
const file = (entries: ImportEntry[]): ImportFile => ({ entries, collections: [], leftOut: [] });
async function importInto(library: Library, source: ImportEntry[] | ImportFile, privateByDefault = true) {
  const plan = planImport(Array.isArray(source) ? file(source) : source, await library.load(), privateByDefault);
  await library.applyImport(plan);
  return plan;
}
const fresh = () => new Library(`import-${n++}`);

describe('bookmark files', () => {
  it('reads Diigo entries, unescaped text and all', () => {
    const [a, b, c, script, blank] = readBookmarks(DIIGO);
    expect(a).toMatchObject({ url: 'http://example.com/a?x=1&y=2', title: 'A & B', tags: ['one', 'two words'], private: true, savedAt: 1_700_000_000_000, description: 'First line\nsecond line' });
    expect(b).toMatchObject({ title: 'The <INPUT> element', tags: [], private: false, description: '' });
    expect(c?.url).toBe('https://example.com/c?q="quoted"&z=1');
    expect(script).toMatchObject({ url: 'javascript:void(0)', savedAt: null });
    expect(blank?.url).toBe('');
  });

  it('reads files from other tools, whose attributes it does not know', () => {
    const [page] = readBookmarks('<DT><A HREF="https://example.com/a" TARGET="_blank" TAGS="x,y" DATA-COVER="https://example.com/c.png">A &constructor; B</A>');
    expect(page).toMatchObject({ url: 'https://example.com/a', tags: ['x', 'y'], title: 'A &constructor; B' });
  });

  it('turns browser folders into collections named by their path', () => {
    const got = readBookmarks(CHROME).map((e) => [e.title, e.collections, e.private]);
    expect(got).toEqual([
      ['Bar', [], null], ['Food', ['Food & drink'], null], ['Bread', ['Food & drink / Bread'], null],
      ['Food 2', ['Food & drink'], null], ['Other', [], null],
    ]);
  });

  it('reads back what the bookmark export writes', async () => {
    const library = fresh();
    await importInto(library, readBookmarks(DIIGO));
    const { pages } = await library.load();
    const again = readBookmarks(toBookmarksHtml(pages));
    const pick = (p: { url: string; title: string; description: string; tags: string[]; private: boolean | null; savedAt: number | null }) =>
      [p.url, p.title, p.description, p.tags, p.private, p.savedAt];
    expect(again.map(pick)).toEqual(pages.map(pick));
  });
});

describe('Memex files', () => {
  it('keeps Spaces, tags, dates, notes, colors, positions and the original markup', () => {
    const [b, undated] = readMemex(MEMEX).entries;
    expect(b).toMatchObject({ collections: ['My Space'], tags: ['m'], savedAt: Date.parse('2007-01-01') });
    expect(b?.annotations[0]).toEqual({
      id: 'memex:1', quote: 'Hello there\nworld & all', note: '', color: 'one', createdAt: Date.parse('2024-01-02'), updatedAt: null,
      selector: { quote: 'x', descriptor: { content: [1] } }, source: 'memex-1', collections: [],
      original: { quote: '<p>Hello <strong>there</strong></p><p>world&nbsp;&amp; all</p>' },
    });
    expect(b?.annotations[1]?.note).toBe('plain a < b');
    expect(undated?.savedAt).toBeNull();
  });

  it('refuses a file with a broken entry rather than dropping it', () => {
    expect(() => readMemex(memex([{ title: 'no url' }]))).toThrow('Page 1');
    expect(() => readMemex(memex([{ url: 'https://e.com', annotations: [{}] }]))).toThrow('Highlight 1 on page 1');
  });

  it('converts markup to text without treating a bare < as a tag', () => {
    expect(htmlToText('<ul><li>a &lt; b</li><li>5 < 6<br>c</li></ul>')).toBe('a < b\n5 < 6\nc');
  });
});

describe('details that the first Memex import left out', () => {
  const byName = async (library: Library) => new Map((await library.listCollections()).map((c) => [c.name, c]));

  it('are imported: publication, nesting, dates and highlight collections', async () => {
    const library = fresh();
    await importInto(library, readMemex(FULL));
    const names = await byName(library);
    const [space, outer, own] = ['My Space', 'Outer', 'Only highlights'].map((name) => names.get(name));
    expect(space?.parent).toBe(outer?.id);
    expect(outer?.parent).toBeNull();
    const page = await library.getPage('example.com/b');
    expect(page).toMatchObject({
      authors: ['Zed First', 'Amy Second'], publication: 'The Paper', publishedAt: Date.parse('2006-05-04T12:00:00Z'),
      accessedAt: Date.parse('2007-02-01'), previewUrl: 'https://example.com/i.png', collections: [space?.id],
      collectionDates: { [space?.id ?? '']: Date.parse('2007-01-05') },
    });
    const highlights = await library.annotationsFor('example.com/b');
    expect(highlights.map((a) => a.collections)).toEqual([[own?.id], []]);
    expect((await library.getPage('example.com/undated'))?.previewUrl).toBe('');
  });

  it('are added to a library that was imported without them, changing nothing else', async () => {
    const library = fresh();
    await importInto(library, readMemex(MEMEX));
    const before = await library.load();
    const plan = await importInto(library, readMemex(FULL));
    expect(plan.counts).toMatchObject({ newPages: 0, matched: 2, changed: 1, newAnnotations: 0 });
    expect(plan.changedAnnotations).toHaveLength(1);
    expect(plan.changedCollections).toHaveLength(1);
    const after = await library.load();
    expect([after.pages.length, after.annotations.length]).toEqual([before.pages.length, before.annotations.length]);
    expect((await library.getPage('example.com/b'))?.authors).toEqual(['Zed First', 'Amy Second']);
    const plain = (a: (typeof after.annotations)[number]) => ({ ...a, collections: null, stamps: null });
    expect(after.annotations.map(plain)).toEqual(before.annotations.map(plain));
  });

  it('do not replace what is already there', async () => {
    const library = fresh();
    await importInto(library, readMemex(FULL));
    const names = await byName(library);
    const id = (name: string) => names.get(name)?.id ?? '';
    await library.moveCollection(id('My Space'), id('Only highlights'));
    await library.editPage('example.com/b', { authors: ['Mine'] });
    const plan = await importInto(library, readMemex(FULL));
    expect(plan).toMatchObject({ changedPages: [], changedCollections: [] });
    expect((await byName(library)).get('My Space')?.parent).toBe(id('Only highlights'));
  });

  it('never nest a collection inside itself, whatever the file says', async () => {
    const library = fresh();
    await importInto(library, readMemex({ ...FULL, collections: [{ name: 'A', parent: 'B' }, { name: 'B', parent: 'A' }, { name: 'C', parent: 'c' }] }));
    const names = await byName(library);
    expect(names.get('A')?.parent).toBe(names.get('B')?.id);
    expect(names.get('B')?.parent).toBeNull();
    expect(names.get('C')?.parent).toBeNull();
  });

  it('are named when they are still not imported', () => {
    expect(readMemex(FULL).leftOut).toEqual([
      { what: 'preview image links that are not web addresses', count: 1, from: 'page' },
      { what: 'saved page text', count: 1, from: 'page' },
      { what: 'mystery', count: 1, from: 'page' },
    ]);
    expect(readMemex(MEMEX).leftOut).toEqual([]);
  });
});

describe('choosing a file', () => {
  it('refuses anything else and says what it takes', async () => {
    for (const other of ['hello', '{"a":1}', '<html></html>', 'PK\u0003\u0004']) {
      await expect(readImportFile(new Blob([other]))).rejects.toThrow('Choose a bookmark file');
    }
  });
});

describe('planning and writing', () => {
  it('previews counts and says why entries are left out', async () => {
    const plan = planImport(file(readBookmarks(DIIGO)), await fresh().load(), true);
    expect(plan.counts).toMatchObject({ entries: 5, newPages: 3, matched: 0, newAnnotations: 0 });
    expect(plan.skipped.map((s) => s.reason)).toEqual(['Not a web address', 'No address']);
  });

  it('combines a page found in two sources', async () => {
    const library = fresh();
    await importInto(library, readBookmarks(DIIGO));
    const plan = await importInto(library, readMemex(MEMEX));
    expect(plan.counts).toMatchObject({ newPages: 1, matched: 1, changed: 1, newAnnotations: 2 });
    const page = await library.getPage('example.com/b');
    const [space] = await library.listCollections();
    expect(space?.name).toBe('My Space');
    expect(page).toMatchObject({
      url: 'https://example.com/b', title: 'The <INPUT> element', description: 'D', tags: ['m'], collections: [space?.id], private: false, savedAt: Date.parse('2007-01-01'),
    });
    expect(await library.annotationsFor('example.com/b')).toHaveLength(2);
  });

  it('makes the page private if either side is', async () => {
    const library = fresh();
    const entry = (isPrivate: boolean | null): ImportEntry => ({ url: 'https://example.com/p', title: '', description: '', tags: [], collections: [], private: isPrivate, savedAt: null, annotations: [] });
    await importInto(library, [entry(null)], false);
    expect((await library.getPage('example.com/p'))?.private).toBe(false);
    await importInto(library, [entry(true)], false);
    await importInto(library, [entry(false)], false);
    expect((await library.getPage('example.com/p'))?.private).toBe(true);
  });

  it('changes nothing the second time', async () => {
    const library = fresh();
    for (const entries of [readBookmarks(DIIGO), readBookmarks(CHROME), readMemex(MEMEX), readMemex(FULL)]) {
      await importInto(library, entries);
      const before = await library.snapshot();
      const again = await importInto(library, entries);
      expect(again).toMatchObject({ newPages: [], changedPages: [], newAnnotations: [], changedAnnotations: [], newCollections: [], changedCollections: [] });
      expect(await library.snapshot()).toEqual(before);
    }
  });

  it('leaves out a page the user deleted, for every kind of file', async () => {
    for (const [source, key, annotations] of [[file(readBookmarks(DIIGO)), 'example.com/b', 0], [readMemex(FULL), 'example.com/b', 2]] as const) {
      const library = fresh();
      await importInto(library, source);
      await library.deletePage(key);
      const before = await library.snapshot();
      const again = await importInto(library, source);
      expect(again.removed).toEqual([{ title: source.entries.find((e) => e.url.endsWith('/b'))?.title, url: expect.stringContaining('/b') as string, annotations }]);
      expect(again.counts).toMatchObject({ newPages: 0, newAnnotations: 0 });
      expect(await library.snapshot()).toEqual(before);
    }
  });

  it('leaves out the old address of a moved page, and says which highlights are new', async () => {
    const library = fresh();
    await importInto(library, readMemex(MEMEX));
    await library.editPage('example.com/b', { url: 'https://example.com/moved' });
    const before = await library.snapshot();
    expect((await importInto(library, readMemex(MEMEX))).removed).toMatchObject([{ url: 'https://www.example.com/b', annotations: 0 }]);
    const newer = memex([{ ...MEMEX.pages[0], spaces: ['New Space'], annotations: [annotation('1'), annotation('3')] }]);
    const plan = await importInto(library, readMemex(newer));
    expect(plan.removed).toMatchObject([{ annotations: 1 }]);
    expect(plan.newCollections).toEqual([]);
    expect(await library.snapshot()).toEqual(before);
  });

  it('takes a deleted page again, with its highlights, once the user has saved it again', async () => {
    const library = fresh();
    await importInto(library, readMemex(MEMEX));
    await library.deletePage('example.com/b');
    await library.savePage({ url: 'https://example.com/b', title: 'Mine', description: '', tags: [], collections: [], private: true });
    expect((await importInto(library, readMemex(MEMEX))).removed).toEqual([]);
    expect(await library.getPage('example.com/b')).toMatchObject({ title: 'Mine', tags: ['m'] });
    expect(await library.annotationsFor('example.com/b')).toHaveLength(2);
  });

  it('leaves the inbox alone', async () => {
    const library = fresh();
    await library.savePage({ url: 'https://example.com/b', title: 'Mine', description: '', tags: [], collections: [], private: true });
    await importInto(library, [...readBookmarks(DIIGO), ...readMemex(MEMEX).entries]);
    const inbox = (await library.load()).pages.filter((p) => p.inbox === 1);
    expect(inbox.map((p) => p.title)).toEqual(['Mine']);
  });
});
