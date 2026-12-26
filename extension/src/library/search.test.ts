import { describe, expect, it } from 'vitest';
import { makeLibrary } from '../../tests/support/generate';
import type { ListData } from '../store/library';
import { searchTextRow } from '../store/search-text';
import { childrenOf } from '../store/tree';
import type { LibraryData } from '../store/types';
import { LibraryIndex, matchesInHighlights, matchingAnnotation, matchingText, type Filters } from './search';

const ALL: Filters = { view: { kind: 'all' }, query: '', tags: [], state: 'any', highlightsOnly: false };
const listData = ({ pages, annotations, collections }: LibraryData): ListData => ({
  pages, collections, searchText: [...new Set(annotations.map((a) => a.pageKey))].map((key) => searchTextRow(key, annotations.filter((a) => a.pageKey === key))),
});
const data = makeLibrary(1000, 80);
const index = new LibraryIndex(listData(data));
const find = (f: Partial<Filters>) => index.find({ ...ALL, ...f });

describe('finding items', () => {
  it('lists newest first with undated pages last', () => {
    const dates = find({}).map((i) => i.page.savedAt);
    const known = dates.filter((d) => d !== null);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(dates.slice(0, known.length)).toEqual(known);
  });

  it('finds a word that is only in a highlight, and says which highlight', () => {
    const [item, ...rest] = find({ query: 'QUOTE13' });
    if (!item) throw new Error('nothing found');
    expect(rest).toEqual([]);
    expect(matchesInHighlights(item, 'quote13')).toBe(true);
    expect(matchingAnnotation(data.annotations.filter((a) => a.pageKey === item.page.key), 'quote13')?.id).toBe('a13');
    expect(matchesInHighlights(item, item.page.title)).toBe(false);
    expect(matchesInHighlights(item, ' ')).toBe(false);
  });

  it('finds an item by one word of its title and one of a highlight', () => {
    const own = makeLibrary(2, 1);
    const [page] = own.pages;
    const [highlight] = own.annotations;
    if (!page || !highlight) throw new Error('empty');
    Object.assign(page, { title: 'Recipe' });
    Object.assign(highlight, { quote: 'Contains Saffron' });
    const found = new LibraryIndex(listData(own)).find({ ...ALL, query: 'saffron recipe' });
    expect(found.map((i) => i.page.key)).toEqual([page.key]);
  });

  it('shows the quote or the note, whichever has the searched words', () => {
    const [a] = makeLibrary(1, 1).annotations;
    if (!a) throw new Error('empty');
    const both = { ...a, quote: 'contains saffron', note: 'my remark' };
    expect(matchingText(both, 'recipe saffron')).toBe(both.quote);
    expect(matchingText(both, ' remark')).toBe(both.note);
  });

  it('needs every word', () => {
    const title = find({})[5]?.page.title ?? '';
    expect(find({ query: title }).length).toBeGreaterThan(0);
    expect(find({ query: `${title} nowhere` })).toEqual([]);
  });

  it('combines view, tags, state and highlights', () => {
    const tag = find({}).find((i) => i.page.tags.length > 1)?.page.tags ?? [];
    expect(find({ tags: tag }).every((i) => tag.every((t) => i.page.tags.includes(t)))).toBe(true);
    expect(find({ view: { kind: 'inbox' } }).map((i) => i.page.inbox)).toEqual([1, 1]);
    expect(find({ state: 'read' })).toHaveLength(998);
    expect(find({ view: { kind: 'collection', id: 'c3' } }).every((i) => i.page.collections.includes('c3'))).toBe(true);
    expect(find({ highlightsOnly: true })).toHaveLength(10);
  });

  it('finds authors and publications', () => {
    expect(find({ query: 'author 25' }).some((i) => i.page.authors.includes('Author 25'))).toBe(true);
    expect(find({ query: 'paper 0' }).some((i) => i.page.publication === 'Paper 0')).toBe(true);
  });

  it('lists and counts a page once in every collection around it, and through its highlights', () => {
    const data = makeLibrary(3, 1);
    const [a, b] = data.pages;
    const [highlight] = data.annotations;
    if (!a || !b || !highlight) throw new Error('empty');
    for (const p of data.pages) p.collections = [];
    // c2 is inside c1, which is inside c0. c3 and c4 form a loop, and c5's parent is gone.
    const parents: Record<string, string> = { c2: 'c1', c1: 'c0', c3: 'c4', c4: 'c3', c5: 'gone' };
    for (const c of data.collections) c.parent = parents[c.id] ?? null;
    b.collections = ['c2', 'c0', 'c3', 'c5'];
    highlight.pageKey = a.key;
    highlight.collections = ['c1'];
    const own = new LibraryIndex(listData(data));
    const inView = (id: string) => own.find({ ...ALL, view: { kind: 'collection', id } }).map((i) => i.page.key).sort();
    expect(inView('c0')).toEqual([a.key, b.key].sort());
    expect(inView('c1')).toEqual([a.key, b.key].sort());
    expect(inView('c2')).toEqual([b.key]);
    expect(inView('c3')).toEqual([b.key]);
    expect(inView('c5')).toEqual([b.key]);
    expect(Object.fromEntries(own.viewCounts().collections)).toEqual({ c0: 2, c1: 2, c2: 1, c3: 1, c5: 1 });
    const top = childrenOf(data.collections).get(null)?.map((c) => c.id);
    expect(top).toEqual(['c0', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']);
  });

  it('follows updates', () => {
    const own = new LibraryIndex(listData(makeLibrary(3)));
    const page = own.find(ALL)[0]?.page;
    if (!page) throw new Error('empty');
    own.update(page.key, { ...page, title: 'Renamed' }, { key: page.key, count: 1, text: 'saffron', collections: ['c1'] });
    expect(own.find({ ...ALL, query: 'renamed saffron', highlightsOnly: true, view: { kind: 'collection', id: 'c1' } })).toHaveLength(1);
    own.update(page.key, undefined, undefined);
    expect(own.viewCounts().all).toBe(2);
  });
});
