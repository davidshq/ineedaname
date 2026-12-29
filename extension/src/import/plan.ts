/**
 * Works out what an import would do, without doing it. The preview and the
 * write both use this one result, so what the user approves is what happens.
 */
import { same, type AnnotationGains, type ImportChanges } from '../store/library';
import { cleanName, cleanTags } from '../store/names';
import { isInside } from '../store/tree';
import type { AnnotationFields, LibraryData, PageFields } from '../store/types';
import { blankPageDetails } from '../store/upgrade';
import { normalizeUrl } from '../url/normalize';

/** Its collections are names. */
export type ImportAnnotation = Omit<AnnotationFields, 'pageKey'> & { id: string };

type Publication = Pick<PageFields, 'authors' | 'publication' | 'publishedAt' | 'accessedAt' | 'previewUrl'>;

/** One bookmark or page as a file describes it. Collections are names; null means the file did not say. */
export interface ImportEntry {
  url: string;
  title: string;
  description: string;
  tags: string[];
  collections: string[];
  private: boolean | null;
  /** True if the file marks the page for the inbox. Only then does an import touch the inbox. */
  inbox?: boolean;
  savedAt: number | null;
  annotations: ImportAnnotation[];
  /** When the page was put in each collection, by name. */
  collectionDates?: Record<string, number>;
  details?: Publication;
}

/** A kind of information that the file has and the library does not take. */
export interface LeftOut {
  what: string;
  count: number;
  from: 'page' | 'highlight';
}

export interface ImportFile {
  entries: ImportEntry[];
  /** Collections the file lists by themselves, with the name of the one each is inside. */
  collections: { name: string; parent: string | null }[];
  leftOut: LeftOut[];
}

export interface SkippedEntry {
  title: string;
  url: string;
  reason: string;
  annotations: number;
}

export interface RemovedEntry {
  title: string;
  url: string;
  /** Highlights and notes that are nowhere in the library. Those of a moved page went with it. */
  annotations: number;
}

export interface ImportPlan extends ImportChanges {
  counts: {
    /** Entries in the file. */
    entries: number;
    newPages: number;
    /** Entries for a page that came earlier in the same file. */
    repeats: number;
    /** Pages already in the library. */
    matched: number;
    /** Matched pages that gain something. Going to the inbox does not count. */
    changed: number;
    /** Pages that are not in the inbox now and will be. */
    toInbox: number;
    newAnnotations: number;
    /** Highlights left out because the user removed them. */
    removedHighlights: number;
  };
  skipped: SkippedEntry[];
  /** Entries for pages that the user deleted or moved to another address. */
  removed: RemovedEntry[];
  leftOut: LeftOut[];
}

type Draft = PageFields & { isNew: boolean };

export function planImport(
  { entries, collections, leftOut }: ImportFile,
  library: LibraryData & { change: number; deletedPages: ReadonlySet<string>; removedHighlights: ReadonlySet<string> },
  privateByDefault: boolean,
): ImportPlan {
  const existing = new Map(library.pages.map((p) => [p.key, p]));
  const knownAnnotations = new Map<string, Omit<AnnotationFields, 'pageKey'>>(library.annotations.map((a) => [a.id, a]));
  const gains = new Map<string, AnnotationGains>();
  const collectionIds = new Map(library.collections.map((c) => [c.name.toLowerCase(), c.id]));
  const parentOf = new Map(library.collections.map((c) => [c.id, c.parent]));
  const drafts = new Map<string, Draft>();
  const plan: ImportPlan = {
    basedOn: library.change,
    newPages: [],
    changedPages: [],
    newAnnotations: [],
    changedAnnotations: [],
    newCollections: [],
    changedCollections: [],
    counts: { entries: entries.length, newPages: 0, repeats: 0, matched: 0, changed: 0, toInbox: 0, newAnnotations: 0, removedHighlights: 0 },
    skipped: [],
    removed: [],
    leftOut,
  };

  const leftRemoved = new Set<string>();

  const collectionId = (rawName: string): string | null => {
    const name = cleanName(rawName);
    if (!name) return null;
    const known = collectionIds.get(name.toLowerCase());
    if (known) return known;
    const id = crypto.randomUUID();
    collectionIds.set(name.toLowerCase(), id);
    parentOf.set(id, null);
    plan.newCollections.push({ id, name, parent: null });
    return id;
  };
  const collectionIdsOf = (names: readonly string[]) => names.map(collectionId).filter((id) => id !== null);

  for (const c of collections) collectionId(c.name);
  for (const c of collections) {
    const id = collectionId(c.name);
    const parent = c.parent === null ? null : collectionId(c.parent);
    // One that is already inside another stays there, and none may end up inside itself.
    if (id === null || parent === null || parentOf.get(id) !== null || isInside(parentOf, parent, id)) continue;
    parentOf.set(id, parent);
    const created = plan.newCollections.find((n) => n.id === id);
    if (created) created.parent = parent;
    else plan.changedCollections.push({ id, parent });
  }

  for (const entry of entries) {
    const key = normalizeUrl(entry.url);
    if (key === null) {
      const reason = entry.url ? 'Not a web address' : 'No address';
      plan.skipped.push({ title: entry.title, url: entry.url, reason, annotations: entry.annotations.length });
      continue;
    }
    // Before anything of the entry is used, or its collections would be created.
    if (library.deletedPages.has(key)) {
      const annotations = entry.annotations.filter((a) => !knownAnnotations.has(a.id) && !library.removedHighlights.has(a.id)).length;
      plan.removed.push({ title: entry.title, url: entry.url, annotations });
      continue;
    }
    const incoming: PageFields = {
      url: entry.url,
      title: cleanName(entry.title),
      description: entry.description.trim(),
      tags: cleanTags(entry.tags),
      collections: collectionIdsOf(entry.collections),
      private: entry.private ?? privateByDefault,
      inbox: entry.inbox ? 1 : 0,
      savedAt: entry.savedAt,
      ...blankPageDetails(),
      ...entry.details,
      collectionDates: Object.fromEntries(
        Object.entries(entry.collectionDates ?? {}).flatMap(([name, at]) => collectionIdsOf([name]).map((id) => [id, at])),
      ),
    };
    const before = drafts.get(key) ?? existing.get(key);
    if (drafts.has(key)) plan.counts.repeats++;
    if (!before) {
      drafts.set(key, { ...incoming, isNew: true });
    } else {
      const isNew = drafts.get(key)?.isNew ?? false;
      drafts.set(key, { ...combine(before, incoming, entry.private), isNew });
    }
    for (const { id, ...fields } of entry.annotations) {
      if (library.removedHighlights.has(id)) {
        leftRemoved.add(id);
        continue;
      }
      const inCollections = [...new Set(collectionIdsOf(fields.collections))];
      const known = knownAnnotations.get(id);
      if (known) {
        const gained = gainsOf(known, { ...fields, collections: inCollections });
        if (Object.keys(gained).length === 0) continue;
        // Together with what an earlier copy in the same file added.
        gains.set(id, { ...gains.get(id), ...gained });
        knownAnnotations.set(id, { ...known, ...gained });
      } else {
        const added = { ...fields, collections: inCollections };
        plan.newAnnotations.push({ id, fields: { ...added, pageKey: key } });
        knownAnnotations.set(id, added);
      }
    }
  }

  for (const [key, { isNew, ...fields }] of drafts) {
    const old = existing.get(key);
    if (isNew || !old) {
      plan.newPages.push({ key, fields });
      continue;
    }
    plan.counts.matched++;
    const changes = differences(old, fields);
    if (Object.keys(changes).length) plan.changedPages.push({ key, changes });
  }
  plan.changedAnnotations = [...gains].map(([id, changes]) => ({ id, changes }));
  plan.counts.newPages = plan.newPages.length;
  plan.counts.changed = plan.changedPages.filter((p) => Object.keys(p.changes).some((f) => f !== 'inbox')).length;
  plan.counts.toInbox = [...plan.newPages.map((p) => p.fields), ...plan.changedPages.map((p) => p.changes)].filter((f) => f.inbox === 1).length;
  plan.counts.newAnnotations = plan.newAnnotations.length;
  plan.counts.removedHighlights = leftRemoved.size;
  return plan;
}

/** What a known highlight gains from another copy of it: collections, and a note if it has none. */
function gainsOf(known: Omit<AnnotationFields, 'pageKey'>, incoming: Omit<AnnotationFields, 'pageKey'>): AnnotationGains {
  const collections = [...new Set([...known.collections, ...incoming.collections])];
  const { note, updatedAt, original } = incoming;
  return {
    ...(collections.length > known.collections.length ? { collections } : {}),
    ...(note && !known.note ? {
      note,
      ...(updatedAt === null ? {} : { updatedAt }),
      ...(original?.note === undefined ? {} : { original: { ...known.original, note: original.note } }),
    } : {}),
  };
}

/** Adds what the incoming page knows. What is already there wins, except that private, the inbox and the earliest date do. */
function combine(before: PageFields, incoming: PageFields, isPrivate: boolean | null): PageFields {
  const dates = [before.savedAt, incoming.savedAt].filter((d) => d !== null);
  return {
    url: before.url,
    title: before.title || incoming.title,
    description: before.description || incoming.description,
    tags: cleanTags([...before.tags, ...incoming.tags]),
    collections: [...new Set([...before.collections, ...incoming.collections])],
    private: before.private || isPrivate === true,
    inbox: before.inbox || incoming.inbox,
    savedAt: dates.length ? Math.min(...dates) : null,
    collectionDates: { ...incoming.collectionDates, ...before.collectionDates },
    authors: before.authors.length ? before.authors : incoming.authors,
    publication: before.publication || incoming.publication,
    publishedAt: before.publishedAt ?? incoming.publishedAt,
    accessedAt: before.accessedAt ?? incoming.accessedAt,
    previewUrl: before.previewUrl || incoming.previewUrl,
  };
}

function differences(old: PageFields, next: PageFields): Partial<PageFields> {
  const fields = Object.keys(next) as (keyof PageFields)[];
  return Object.fromEntries(fields.filter((f) => !same(next[f], old[f])).map((f) => [f, next[f]]));
}
