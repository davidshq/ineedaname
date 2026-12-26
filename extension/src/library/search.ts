import type { ListData } from '../store/library';
import { annotationText, type SearchTextRow } from '../store/search-text';
import { withOuter } from '../store/tree';
import type { AnnotationRecord, CollectionRecord, PageRecord } from '../store/types';

export interface Item {
  page: PageRecord;
  /** Lowercase text of the page's own details. */
  text: string;
  /** What is searched and counted of its highlights. They are not in memory themselves. */
  highlights: Omit<SearchTextRow, 'key'>;
}

export type View = { kind: 'inbox' } | { kind: 'all' } | { kind: 'collection'; id: string };

export interface Filters {
  view: View;
  query: string;
  tags: string[];
  state: 'any' | 'inbox' | 'read';
  highlightsOnly: boolean;
}

export const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

const has = (text: string, all: readonly string[]) => all.every((w) => text.includes(w));

const ownText = (page: PageRecord) => [page.title, page.url, page.description, ...page.tags, ...page.authors, page.publication].join('\n').toLowerCase();

const NONE: Item['highlights'] = { count: 0, text: '', collections: [] };

const makeItem = (page: PageRecord, highlights: SearchTextRow | undefined): Item => ({ page, text: ownText(page), highlights: highlights ?? NONE });

/** Every collection that lists the item: its own, those of its highlights, and the ones those are inside. */
function listedIn({ page, highlights }: Item, outer: ReadonlyMap<string, string[]>): Set<string> {
  const found = new Set<string>();
  for (const id of page.collections) outer.get(id)?.forEach((o) => found.add(o));
  for (const id of highlights.collections) outer.get(id)?.forEach((o) => found.add(o));
  return found;
}

/** Newest first; undated pages last. */
const byDate = (a: Item, b: Item) =>
  (b.page.savedAt ?? -1) - (a.page.savedAt ?? -1) || (a.page.key < b.page.key ? -1 : 1);

/** Every page and the text of its highlights in memory. Scanning it is fast enough that no search index is needed. */
export class LibraryIndex {
  private readonly items = new Map<string, Item>();
  private ordered: Item[] | null = null;
  collections: CollectionRecord[];

  constructor(data: ListData) {
    const highlights = new Map(data.searchText.map((row) => [row.key, row]));
    for (const page of data.pages) this.items.set(page.key, makeItem(page, highlights.get(page.key)));
    this.collections = data.collections;
  }

  get(key: string): Item | undefined {
    return this.items.get(key);
  }

  /** Replaces one page, or removes it if `page` is undefined. */
  update(key: string, page: PageRecord | undefined, highlights: SearchTextRow | undefined): void {
    if (page) this.items.set(key, makeItem(page, highlights));
    else this.items.delete(key);
    this.ordered = null;
  }

  find(filters: Filters): Item[] {
    this.ordered ??= [...this.items.values()].sort(byDate);
    const wanted = words(filters.query);
    const tags = filters.tags.map((t) => t.toLowerCase());
    const { view, state, highlightsOnly } = filters;
    const outer = withOuter(this.collections);
    return this.ordered.filter((item) => {
      const { page, text, highlights } = item;
      if (view.kind === 'inbox' && page.inbox !== 1) return false;
      if (view.kind === 'collection' && !listedIn(item, outer).has(view.id)) return false;
      if (state !== 'any' && (page.inbox === 1) !== (state === 'inbox')) return false;
      if (highlightsOnly && highlights.count === 0) return false;
      if (tags.length && !tags.every((t) => page.tags.some((x) => x.toLowerCase() === t))) return false;
      // No word has a space, so none can begin in one text and end in the other.
      return wanted.every((w) => text.includes(w) || highlights.text.includes(w));
    });
  }

  viewCounts(): { inbox: number; all: number; collections: Map<string, number> } {
    const collections = new Map<string, number>();
    const outer = withOuter(this.collections);
    let inbox = 0;
    for (const item of this.items.values()) {
      inbox += item.page.inbox;
      for (const id of listedIn(item, outer)) collections.set(id, (collections.get(id) ?? 0) + 1);
    }
    return { inbox, all: this.items.size, collections };
  }
}

/** The part of a highlight, its quote or its note, that has more of the searched words. */
export function matchingText(a: AnnotationRecord, query: string): string {
  const hits = (text: string) => words(query).filter((w) => text.toLowerCase().includes(w)).length;
  return hits(a.note) > hits(a.quote) ? a.note : a.quote;
}

/** Whether it takes the highlights to explain why an item matched, because the page's own details do not. */
export const matchesInHighlights = (item: Item, query: string): boolean => !has(item.text, words(query));

/** The highlight or note that has most of the searched words. */
export function matchingAnnotation(annotations: AnnotationRecord[], query: string): AnnotationRecord | undefined {
  const wanted = words(query);
  let best: AnnotationRecord | undefined;
  let most = 0;
  for (const a of annotations) {
    const text = annotationText(a);
    const n = wanted.filter((w) => text.includes(w)).length;
    if (n > most) [best, most] = [a, n];
  }
  return best;
}
