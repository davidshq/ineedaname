import { withOuter } from '../store/tree';
import type { AnnotationRecord, CollectionRecord, LibraryData, PageRecord } from '../store/types';

export interface Item {
  page: PageRecord;
  annotations: AnnotationRecord[];
  /** Lowercase text of everything searchable. */
  text: string;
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

const annotationText = (a: AnnotationRecord) => `${a.quote}\n${a.note}`.toLowerCase();

function makeItem(page: PageRecord, annotations: AnnotationRecord[]): Item {
  return { page, annotations, text: [ownText(page), ...annotations.map(annotationText)].join('\n') };
}

/** Every collection that lists the item: its own, those of its highlights, and the ones those are inside. */
function listedIn({ page, annotations }: Item, outer: ReadonlyMap<string, string[]>): Set<string> {
  const found = new Set<string>();
  for (const id of page.collections) outer.get(id)?.forEach((o) => found.add(o));
  for (const a of annotations) for (const id of a.collections) outer.get(id)?.forEach((o) => found.add(o));
  return found;
}

/** Newest first; undated pages last. */
const byDate = (a: Item, b: Item) =>
  (b.page.savedAt ?? -1) - (a.page.savedAt ?? -1) || (a.page.key < b.page.key ? -1 : 1);

/** The whole library in memory. Scanning it is fast enough that no search index is needed. */
export class LibraryIndex {
  private readonly items = new Map<string, Item>();
  private ordered: Item[] | null = null;
  collections: CollectionRecord[];

  constructor(data: LibraryData) {
    const byPage = new Map<string, AnnotationRecord[]>();
    for (const a of data.annotations) {
      const list = byPage.get(a.pageKey);
      if (list) list.push(a);
      else byPage.set(a.pageKey, [a]);
    }
    for (const page of data.pages) this.items.set(page.key, makeItem(page, byPage.get(page.key) ?? []));
    this.collections = data.collections;
  }

  get(key: string): Item | undefined {
    return this.items.get(key);
  }

  /** Replaces one page, or removes it if `page` is undefined. */
  update(key: string, page: PageRecord | undefined, annotations: AnnotationRecord[]): void {
    if (page) this.items.set(key, makeItem(page, annotations));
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
      const { page, annotations, text } = item;
      if (view.kind === 'inbox' && page.inbox !== 1) return false;
      if (view.kind === 'collection' && !listedIn(item, outer).has(view.id)) return false;
      if (state !== 'any' && (page.inbox === 1) !== (state === 'inbox')) return false;
      if (highlightsOnly && annotations.length === 0) return false;
      if (tags.length && !tags.every((t) => page.tags.some((x) => x.toLowerCase() === t))) return false;
      return has(text, wanted);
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

/** The highlight or note that best explains why an item matched, unless the page's own details already do. */
export function matchingAnnotation(item: Item, query: string): AnnotationRecord | undefined {
  const wanted = words(query);
  if (!wanted.length || has(ownText(item.page), wanted)) return undefined;
  let best: AnnotationRecord | undefined;
  let most = 0;
  for (const a of item.annotations) {
    const text = annotationText(a);
    const n = wanted.filter((w) => text.includes(w)).length;
    if (n > most) [best, most] = [a, n];
  }
  return best;
}
