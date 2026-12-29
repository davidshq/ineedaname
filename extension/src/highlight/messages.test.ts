import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Library } from '../store/library';
import { answerPage, readPageMessage, type PageMessage } from './messages';
import type { StoredSelector } from './selector';

const selector: StoredSelector = [{ type: 'TextQuoteSelector', exact: 'Words', prefix: '', suffix: '' }, { type: 'TextPositionSelector', start: 0, end: 5 }];
const address = 'https://example.com/a';
const tab = { url: `${address}#part`, title: 'From the tab' };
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
    const all: PageMessage[] = [add, { type: 'page-highlights', address }, { type: 'remove-highlight', address, id: 'x' }, { type: 'place-highlight', address, id: 'x', selector }];
    for (const message of all) expect(readPageMessage({ ...message, extra: 1 })).toEqual(message);
  });

  it('are refused when they are not, or are not meant for pages', () => {
    const bad = [
      null, 'add-highlight', {}, { type: 'page-highlights' }, { ...add, quote: 1 }, { ...add, selector: null }, { ...add, selector: [{}, {}] },
      { type: 'remove-highlight', address }, { type: 'place-highlight', address, id: 'x' },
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
    expect(answer).toEqual({ done: { blocked: false, highlights: [{ id: expect.any(String) as string, quote: 'Words', note: '', createdAt: expect.any(Number) as number, selector, unplaced: false }] } });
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
    expect(await answerPage(library, { type: 'page-highlights', address }, tab, changed)).toEqual({ done: { blocked: true, highlights: [] } });
    expect(await answerPage(library, { ...add, quote: 'More' }, tab, changed)).toEqual({ error: 'Highlighting is off for this site.' });
    expect(await library.snapshot()).toEqual(before);
  });
});
