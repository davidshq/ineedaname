import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Library } from '../store/library';
import { noteArrival, noteStart } from '../visits/visits';
import { answerPage, readPageMessage, type PageMessage } from './messages';
import type { StoredSelector } from './selector';

const selector: StoredSelector = [{ type: 'TextQuoteSelector', exact: 'Words', prefix: '', suffix: '' }, { type: 'TextPositionSelector', start: 0, end: 5 }];
const address = 'https://example.com/a';
const tab = { id: 1, url: `${address}#part`, title: 'From the tab' };
const add: PageMessage = { type: 'add-highlight', address, quote: 'Words', selector };

let n = 0;
let library: Library;
const changed = vi.fn();
beforeEach(() => {
  library = new Library(`messages-${n++}`);
  changed.mockClear();
});

describe('messages from a page', () => {
  it('are read when they are as they should be', () => {
    const all: PageMessage[] = [add, { type: 'page-highlights', address }, { type: 'remove-highlight', address, id: 'x' }, { type: 'place-highlight', address, id: 'x', selector },
      { type: 'looked', address, status: 404, found: 0, finished: false }, { type: 'looked', address, status: null, found: 2, finished: true }, { type: 'use-address', address }, { type: 'not-same-page', address }];
    for (const message of all) expect(readPageMessage({ ...message, extra: 1 })).toEqual(message);
  });

  it('are refused when they are not, or are not meant for pages', () => {
    const bad = [
      null, 'add-highlight', {}, { type: 'page-highlights' }, { ...add, quote: 1 }, { ...add, selector: null }, { ...add, selector: [{}, {}] },
      { type: 'remove-highlight', address }, { type: 'place-highlight', address, id: 'x' },
      { type: 'looked', address, found: 0, finished: true }, { type: 'looked', address, status: 404, found: -1, finished: true }, { type: 'looked', address, status: 'x', found: 0, finished: true }, { type: 'looked', address, status: null, found: 0 },
      { type: 'back-up', address, kind: 'manual' }, { type: 'library-changed', address, keys: null }, { type: 'sites-changed', address, sites: [] },
    ];
    for (const message of bad) expect(readPageMessage(message)).toBeNull();
  });
});

describe('answers to a page', () => {
  it('give its highlights, but not page notes or anything else', async () => {
    const added = await answerPage(library, add, tab, changed);
    expect(added).toMatchObject({ done: { savedPage: true } });
    expect(changed).toHaveBeenCalledWith('example.com/a');
    expect(await library.getPage('example.com/a')).toMatchObject({ title: 'From the tab', url: tab.url });
    const answer = await answerPage(library, { type: 'page-highlights', address }, tab, changed);
    expect(answer).toEqual({ done: {
      blocked: false, highlights: [{ id: expect.any(String) as string, quote: 'Words', note: '', createdAt: expect.any(Number) as number, selector, unplaced: false }],
      saved: { as: 'itself', address: tab.url, archive: expect.stringMatching(/^https:\/\/web\.archive\.org\/web\/\d{8}\/https:\/\/example\.com\/a$/) as string },
    } });
  });

  it('refuse when the tab has moved to another page', async () => {
    expect(await answerPage(library, add, { ...tab, url: 'https://example.com/b' }, changed)).toEqual({ error: 'This page has changed its address. Try again.' });
    expect((await library.load()).pages).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
  });

  it('give and take nothing on a blocked site', async () => {
    await answerPage(library, add, tab, changed);
    await library.blockSite('example.com');
    const before = await library.snapshot();
    expect(await answerPage(library, { type: 'page-highlights', address }, tab, changed)).toEqual({ done: { blocked: true, highlights: [], saved: null } });
    expect(await answerPage(library, { ...add, quote: 'More' }, tab, changed)).toEqual({ error: 'Highlighting is off for this site.' });
    expect(await library.snapshot()).toEqual(before);
  });
});

describe('answers at an address that a saved page leads to', () => {
  const there = { id: 1, url: 'https://new.example.com/a', title: 'New' };
  const say = (message: Record<string, unknown>) => {
    const read = readPageMessage({ address: there.url, ...message });
    if (!read) throw new Error('not a message');
    return answerPage(library, read, there, changed);
  };
  const pages = async () => (await library.load()).pages.map((p) => p.key);
  const looked = (found: number) => say({ type: 'looked', status: null, found, finished: true });
  beforeEach(async () => {
    await answerPage(library, add, tab, changed);
    await noteStart(library, 1, address);
    await noteArrival(library, 1, there.url, true, Date.now());
    changed.mockClear();
  });

  it('give the highlights of the saved page, and store no place there', async () => {
    expect(await say({ type: 'page-highlights' })).toMatchObject({ done: { highlights: [{ quote: 'Words', unplaced: false }], saved: { as: 'moved', address: tab.url } } });
  });

  it('ask for the place of an imported highlight at its own address only', async () => {
    const data = await library.snapshot();
    await library.replaceAll({ ...data, annotations: data.annotations.map((a) => ({ ...a, selector: null })) }, (await library.loadList()).change);
    expect(await say({ type: 'page-highlights' })).toMatchObject({ done: { highlights: [{ unplaced: false }] } });
    expect(await answerPage(library, { type: 'page-highlights', address }, tab, changed)).toMatchObject({ done: { highlights: [{ unplaced: true }] } });
  });

  it('add a highlight to the saved page only once one was found', async () => {
    await looked(1);
    expect(await say({ type: 'add-highlight', quote: 'More', selector })).toMatchObject({ done: { savedPage: false } });
    expect(changed).toHaveBeenCalledWith('example.com/a');
    expect(await pages()).toEqual(['example.com/a']);
    expect(await library.annotationsFor('example.com/a')).toHaveLength(2);
  });

  it('save another page when none was found', async () => {
    await looked(0);
    expect(await say({ type: 'add-highlight', quote: 'More', selector })).toMatchObject({ done: { savedPage: true } });
    expect((await pages()).sort()).toEqual(['example.com/a', 'new.example.com/a']);
  });

  it('move the page when the user says so, but only if a highlight was found', async () => {
    expect(await say({ type: 'use-address' })).toHaveProperty('error');
    expect(await pages()).toEqual(['example.com/a']);
    await looked(1);
    expect(await say({ type: 'use-address' })).toEqual({ done: null });
    expect(await pages()).toEqual(['new.example.com/a']);
    expect(await library.annotationsFor('new.example.com/a')).toHaveLength(1);
    expect(changed).toHaveBeenCalledWith('example.com/a', 'new.example.com/a');
  });

  it('change nothing when the new address was saved meanwhile', async () => {
    await looked(1);
    await library.savePage({ url: there.url, title: 'New', description: '', tags: [], collections: [], private: true });
    const before = await library.snapshot();
    expect(await say({ type: 'use-address' })).toEqual({ error: 'This address is already in your library.' });
    expect(await library.snapshot()).toEqual(before);
  });

  it('give nothing more after "Not the same page", and then save a page of its own', async () => {
    await looked(1);
    await say({ type: 'not-same-page' });
    expect(await say({ type: 'page-highlights' })).toMatchObject({ done: { highlights: [], saved: null } });
    expect(await say({ type: 'add-highlight', quote: 'More', selector })).toMatchObject({ done: { savedPage: true } });
  });
});
