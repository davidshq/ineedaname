import Dexie, { type Table } from 'dexie';
import { UserError } from '../errors';
import type { StoredSelector } from '../highlight/selector';
import { normalizeUrl } from '../url/normalize';
import { maxStamp, newDeviceId, nextStamp, type Stamp } from './hlc';
import { cleanName, cleanTags } from './names';
import { annotatedPages, writeSearchText, type SearchTextRow } from './search-text';
import { isInside } from './tree';
import {
  DEFAULT_SETTINGS,
  NO_BACKUPS,
  type AnnotationFields,
  type AnnotationRecord,
  type Arrival,
  type BackupStatus,
  type CollectionRecord,
  type EnteredFields,
  type LibraryData,
  type NewCollections,
  type NewHighlight,
  type PageFields,
  type PageRecord,
  type Settings,
  type Snapshot,
  type Visit,
} from './types';
import { blankPageDetails, upgradeAnnotation, upgradeCollection, upgradePage } from './upgrade';

export class AlreadySavedError extends UserError {
  constructor(readonly key: string) {
    super('That address is already in your library.');
  }
}

export class CannotSaveError extends UserError {
  constructor() {
    super("That address can't be saved. It must start with http:// or https://.");
  }
}

/** The library changed after an import or restore was previewed, so the preview is out of date. */
export class LibraryChangedError extends UserError {
  constructor() {
    super('Your library changed while you were looking at the preview.');
  }
}

export interface ListData {
  pages: PageRecord[];
  /** For the pages that have highlights. */
  searchText: SearchTextRow[];
  collections: CollectionRecord[];
}

/** What an import can add to a known highlight. */
export type AnnotationGains = Partial<Pick<AnnotationFields, 'collections' | 'note' | 'updatedAt' | 'original'>>;

export interface ImportChanges {
  /** Change counter when the plan was made. */
  basedOn: number;
  newPages: { key: string; fields: PageFields }[];
  changedPages: { key: string; changes: Partial<PageFields> }[];
  newAnnotations: { id: string; fields: AnnotationFields }[];
  /** Known highlights that gain collections or a note, each of them once. */
  changedAnnotations: { id: string; changes: AnnotationGains }[];
  newCollections: { id: string; name: string; parent: string | null }[];
  /** Known collections that gain a parent. */
  changedCollections: { id: string; parent: string }[];
}

interface MetaRow {
  name: string;
  value: unknown;
}

const BATCH = 5000;

const ARRIVAL = 'arrival:';

const BLANK_PAGE: PageFields = {
  url: '',
  title: '',
  description: '',
  tags: [],
  collections: [],
  private: true,
  inbox: 0,
  savedAt: null,
  ...blankPageDetails(),
};

const BLANK_HIGHLIGHT: Omit<AnnotationFields, 'pageKey' | 'source'> = {
  quote: '',
  note: '',
  color: null,
  createdAt: null,
  updatedAt: null,
  selector: null,
  original: null,
  collections: [],
};

function stampAll<K extends string>(fields: Record<K, unknown>, stamp: Stamp): Record<K, Stamp> {
  return Object.fromEntries(Object.keys(fields).map((k) => [k, stamp])) as Record<K, Stamp>;
}

/** A record with some fields changed, and those fields stamped. */
function stamped<T extends { stamps: Record<string, Stamp> }>(old: T, changes: Partial<Pick<T, keyof T & keyof T['stamps']>>, stamp: Stamp): T {
  return { ...old, ...changes, stamps: { ...old.stamps, ...stampAll(changes, stamp) } };
}

/** Whether two field values are equal, including lists and the dates by collection. */
export function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b;
  const [x, y] = [new Map(Object.entries(a)), new Map(Object.entries(b))];
  return x.size === y.size && [...x].every(([k, v]) => y.has(k) && y.get(k) === v);
}

/** Copies only known fields, so callers can pass wider objects. */
function pageFields(from: PageFields): PageFields {
  const collections = [...new Set(from.collections)];
  return {
    url: from.url.trim(),
    title: from.title.trim(),
    description: from.description.trim(),
    tags: cleanTags(from.tags),
    collections,
    private: from.private,
    inbox: from.inbox,
    savedAt: from.savedAt,
    collectionDates: Object.fromEntries(Object.entries(from.collectionDates).filter(([id]) => collections.includes(id))),
    authors: from.authors,
    publication: from.publication.trim(),
    publishedAt: from.publishedAt,
    accessedAt: from.accessedAt,
    previewUrl: from.previewUrl,
  };
}

/**
 * The library in IndexedDB. Every change goes through change(), which runs one
 * transaction that also issues the clock stamp, counts the change (so backup
 * knows whether there is anything new), and keeps the tag counts right.
 * Highlights are written through putAnnotations(), which keeps their search text right.
 */
export class Library {
  private readonly db: Dexie;
  private readonly pages: Table<PageRecord, string>;
  private readonly annotations: Table<AnnotationRecord, string>;
  private readonly collections: Table<CollectionRecord, string>;
  private readonly meta: Table<MetaRow, string>;
  private readonly searchText: Table<SearchTextRow, string>;
  private readonly visits: Table<Visit, string>;

  constructor(
    name = 'library',
    private readonly now: () => number = Date.now,
  ) {
    this.db = new Dexie(name);
    this.db.version(1).stores({
      pages: 'key, inbox, savedAt',
      annotations: 'id, pageKey',
      collections: 'id',
      meta: 'name',
    });
    // The indexes are the same; the records gain fields. One transaction: all of it, or the old version stays.
    this.db.version(2).upgrade(async (tx) => {
      await tx.table('pages').toCollection().modify(upgradePage);
      await tx.table('annotations').toCollection().modify(upgradeAnnotation);
      await tx.table('collections').toCollection().modify(upgradeCollection);
    });
    this.db.version(3).stores({ searchText: 'key' }).upgrade(async (tx) => {
      const annotations = tx.table<AnnotationRecord, string>('annotations');
      await writeSearchText(annotations, tx.table('searchText'), await annotatedPages(annotations));
    });
    this.db.version(4).stores({ visits: 'key, leadsTo' });
    this.pages = this.db.table('pages');
    this.annotations = this.db.table('annotations');
    this.collections = this.db.table('collections');
    this.meta = this.db.table('meta');
    this.searchText = this.db.table('searchText');
    this.visits = this.db.table('visits');
  }

  close(): void {
    this.db.close();
  }

  // ---- reading

  async getPage(key: string): Promise<PageRecord | undefined> {
    const page = await this.pages.get(key);
    return page && page.deleted === null ? page : undefined;
  }

  async annotationsFor(key: string): Promise<AnnotationRecord[]> {
    const rows = await this.annotations.where('pageKey').equals(key).toArray();
    return rows.filter((a) => a.deleted === null);
  }

  /**
   * What the library page lists and searches, as of one moment, with the change counter it was read at.
   * Highlights are read when shown, with annotationsFor.
   */
  loadList(): Promise<ListData & { change: number }> {
    return this.db.transaction('r', this.pages, this.searchText, this.collections, this.meta, async () => {
      const [pages, searchText, collections, change] = await Promise.all([
        this.pages.toArray(), this.searchText.toArray(), this.listCollections(), this.changeCounter(),
      ]);
      return { pages: pages.filter((p) => p.deleted === null), searchText, collections, change };
    });
  }

  /** The same for one page. */
  listEntry(key: string): Promise<{ page: PageRecord | undefined; searchText: SearchTextRow | undefined }> {
    return this.db.transaction('r', this.pages, this.searchText, async () => {
      const [page, searchText] = await Promise.all([this.getPage(key), this.searchText.get(key)]);
      return { page, searchText };
    });
  }

  async listCollections(): Promise<CollectionRecord[]> {
    const rows = (await this.collections.toArray()).filter((c) => c.deleted === null);
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Every tag with the number of pages using it, most used first. */
  async tagCounts(): Promise<[string, number][]> {
    const counts = await this.readMeta<Map<string, number>>('tagCounts', new Map());
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  async settings(): Promise<Settings> {
    // Settings stored by an earlier version lack the newer ones.
    return { ...DEFAULT_SETTINGS, ...(await this.readMeta<Partial<Settings>>('settings', {})) };
  }

  async backupStatus(): Promise<BackupStatus> {
    // A status stored by an earlier version lacks the newer fields.
    return { ...NO_BACKUPS, ...(await this.readMeta<Partial<BackupStatus>>('backup', {})) };
  }

  /** Counts changes ever made here. Equal values mean nothing changed in between. */
  changeCounter(): Promise<number> {
    return this.readMeta('changes', 0);
  }

  /** When the oldest change not yet in a backup was made, or null if there is none. */
  unsavedSince(): Promise<number | null> {
    return this.readMeta<number | null>('unsavedSince', null);
  }

  /**
   * Everything not deleted, with the change counter it was read at. Slow and large: loadList is enough unless highlights are needed.
   * `deletedPages` has the keys of the deletion records, which deleting a page leaves and so does changing its address.
   * `removedHighlights` has the ids of those that the user removed by themselves.
   */
  async load(): Promise<LibraryData & { change: number; deletedPages: Set<string>; removedHighlights: Set<string> }> {
    const { change, ...all } = await this.snapshot();
    const live = <T extends { deleted: Stamp | null }>(rows: T[]) => rows.filter((r) => r.deleted === null);
    const deletedPages = new Set(all.pages.filter((p) => p.deleted !== null).map((p) => p.key));
    const removedHighlights = new Set(all.annotations.filter((a) => a.deleted !== null && a.original?.removed).map((a) => a.id));
    return { pages: live(all.pages), annotations: live(all.annotations), collections: live(all.collections), change, deletedPages, removedHighlights };
  }

  /** Everything, deletion records included, as of one moment. */
  snapshot(): Promise<Snapshot & { change: number }> {
    return this.db.transaction('r', this.db.tables, async () => {
      const [pages, annotations, collections, settings, change] = await Promise.all([
        this.pages.toArray(),
        this.annotations.toArray(),
        this.collections.toArray(),
        this.settings(),
        this.changeCounter(),
      ]);
      return { pages, annotations, collections, settings, change };
    });
  }

  /**
   * The same in batches, for a library that is too large to hold twice: first the settings, then the records of
   * each table in the order of their keys. Returns the change counter that all of it was read at.
   * Each batch is a transaction of its own, so the library can change in between. That throws LibraryChangedError,
   * and what `take` was given before is then of no use.
   */
  async readInBatches(take: (rows: Partial<Snapshot>) => void, size = BATCH): Promise<number> {
    const [settings, change] = await this.db.transaction('r', this.meta, () => Promise.all([this.settings(), this.changeCounter()]));
    take({ settings });
    const readAll = async <T>(table: Table<T, string>, keyOf: (row: T) => string, taken: (rows: T[]) => void) => {
      for (let after: string | undefined; ; ) {
        const from = after === undefined ? table.toCollection() : table.where(':id').above(after);
        const rows = await this.db.transaction('r', table, this.meta, async () => {
          if ((await this.changeCounter()) !== change) throw new LibraryChangedError();
          return from.limit(size).toArray();
        });
        taken(rows);
        const last = rows.at(-1);
        if (last === undefined || rows.length < size) return;
        after = keyOf(last);
      }
    };
    await readAll(this.pages, (p) => p.key, (pages) => take({ pages }));
    await readAll(this.annotations, (a) => a.id, (annotations) => take({ annotations }));
    await readAll(this.collections, (c) => c.id, (collections) => take({ collections }));
    return change;
  }

  // ---- changing

  /** Saves a new page. Throws AlreadySavedError rather than touch an existing one. */
  async savePage({ newCollections = [], ...fields }: EnteredFields & NewCollections): Promise<string> {
    const key = normalizeUrl(fields.url.trim());
    if (key === null) throw new CannotSaveError();
    const now = this.now();
    await this.change(async (stamp) => {
      const old = await this.pages.get(key);
      if (old && old.deleted === null) throw new AlreadySavedError(key);
      const collections = await this.collectionIds(fields.collections, newCollections, stamp);
      const record = pageFields({
        ...BLANK_PAGE, ...fields, collections, savedAt: now, inbox: 1, collectionDates: Object.fromEntries(collections.map((id) => [id, now])),
      });
      await this.putPages([{ key, ...record, stamps: stampAll(record, stamp), deleted: null }], [old]);
    });
    return key;
  }

  /** Changes some fields. Returns the page's key, which changes if its address does. */
  async editPage(key: string, { newCollections = [], ...wantedChanges }: Partial<PageFields> & NewCollections): Promise<string> {
    const old = await this.getPage(key);
    if (!old) throw new UserError('That page is no longer in your library.');
    const wanted = pageFields({ ...old, ...wantedChanges });
    const newKey = wanted.url === old.url ? key : normalizeUrl(wanted.url);
    if (newKey === null) throw new CannotSaveError();
    if (!newCollections.length && !Object.keys(wanted).some((f) => !same(wanted[f as keyof PageFields], old[f as keyof PageFields]))) return key;

    await this.change(async (stamp) => {
      const current = await this.pages.get(key);
      if (!current || current.deleted !== null) throw new UserError('That page is no longer in your library.');
      const changes = { ...wantedChanges };
      if (changes.collections || newCollections.length) {
        changes.collections = await this.collectionIds(changes.collections ?? current.collections, newCollections, stamp);
      }
      const added = (changes.collections ?? []).filter((id) => !current.collections.includes(id));
      if (added.length) changes.collectionDates = { ...current.collectionDates, ...Object.fromEntries(added.map((id) => [id, this.now()])) };
      const next = this.edited(current, changes, stamp);
      if (newKey === key) {
        await this.putPages([next], [current]);
        return;
      }
      const target = await this.pages.get(newKey);
      if (target && target.deleted === null) throw new AlreadySavedError(newKey);
      const moved = { ...next, key: newKey, stamps: stampAll(pageFields(next), stamp) };
      await this.putPages([this.tombstone(key, stamp), moved], [current, target]);
      await this.visits.delete(key);
      const attached = await this.annotations.where('pageKey').equals(key).toArray();
      await this.putAnnotations(attached.map((a) => stamped(a, { pageKey: newKey }, stamp)));
    });
    return newKey;
  }

  /** Deletes a page and its highlights, leaving deletion records. */
  async deletePage(key: string): Promise<void> {
    if (!(await this.getPage(key))) return;
    await this.change(async (stamp) => {
      await this.putPages([this.tombstone(key, stamp)], [await this.pages.get(key)]);
      await this.visits.delete(key);
      const attached = await this.annotations.where('pageKey').equals(key).toArray();
      await this.putAnnotations(attached.map((a) => ({ ...a, ...BLANK_HIGHLIGHT, deleted: a.deleted ?? stamp })));
    });
  }

  /**
   * Adds a highlight, and first saves the page if it is not saved, all or nothing. A page that is saved stays as it is.
   * The same highlight a second time changes nothing and returns the first.
   */
  async addHighlight({ url, title, quote, selector }: NewHighlight): Promise<{ key: string; id: string; savedPage: boolean }> {
    const key = normalizeUrl(url);
    if (key === null) throw new CannotSaveError();
    if (!quote.trim()) throw new UserError('There is no text to highlight.');
    return this.change(async (stamp) => {
      const old = await this.pages.get(key);
      const savedPage = !old || old.deleted !== null;
      if (savedPage) {
        const { privateByDefault } = await this.settings();
        const record = pageFields({ ...BLANK_PAGE, url, title, private: privateByDefault, savedAt: this.now(), inbox: 1 });
        await this.putPages([{ key, ...record, stamps: stampAll(record, stamp), deleted: null }], [old]);
      }
      const wanted = JSON.stringify(selector);
      const twin = (await this.annotationsFor(key)).find((a) => a.quote === quote && JSON.stringify(a.selector) === wanted);
      if (twin) return { key, id: twin.id, savedPage };
      const fields: AnnotationFields = { ...BLANK_HIGHLIGHT, pageKey: key, quote, selector, createdAt: this.now(), source: 'ineedaname' };
      const id = crypto.randomUUID();
      await this.putAnnotations([{ id, ...fields, stamps: stampAll(fields, stamp), deleted: null }]);
      return { key, id, savedPage };
    });
  }

  /** Removes one highlight of a page, leaving a deletion record. The page stays. */
  async removeHighlight(key: string, id: string): Promise<void> {
    await this.change(async (stamp) => {
      const old = await this.annotations.get(id);
      if (!old || old.deleted !== null || old.pageKey !== key) return;
      await this.putAnnotations([{ ...old, ...BLANK_HIGHLIGHT, original: { removed: true }, deleted: stamp }]);
    });
  }

  /** Stores where a highlight is, once it has been found. One that already has a place, in any layout, keeps it. */
  async setSelector(key: string, id: string, selector: StoredSelector): Promise<void> {
    await this.change(async (stamp) => {
      const old = await this.annotations.get(id);
      if (!old || old.deleted !== null || old.pageKey !== key || old.selector !== null) return;
      await this.putAnnotations([stamped(old, { selector }, stamp)]);
    });
  }

  /** Creates a collection, or returns the existing one with that name. */
  async createCollection(rawName: string): Promise<string> {
    const name = this.collectionName(rawName);
    const known = await this.collectionNamed(name);
    if (known) return known.id;
    // Another window may have created it since the check above, so this looks again.
    return this.change((stamp) => this.collectionId(name, stamp));
  }

  async renameCollection(id: string, rawName: string): Promise<void> {
    const name = this.collectionName(rawName);
    await this.change(async (stamp) => {
      const clash = await this.collectionNamed(name);
      if (clash && clash.id !== id) throw new UserError(`You already have a collection called "${clash.name}".`);
      const old = await this.collections.get(id);
      if (!old || old.deleted !== null) throw new UserError('That collection no longer exists.');
      await this.collections.put(stamped(old, { name }, stamp));
    });
  }

  /** Puts a collection inside another, or at the top level if parent is null. */
  async moveCollection(id: string, parent: string | null): Promise<void> {
    await this.change(async (stamp) => {
      const all = await this.listCollections();
      const old = all.find((c) => c.id === id);
      if (!old || (parent !== null && !all.some((c) => c.id === parent))) throw new UserError('That collection no longer exists.');
      if (parent !== null && isInside(new Map(all.map((c) => [c.id, c.parent])), parent, id)) {
        throw new UserError("A collection can't go inside itself or a collection it contains.");
      }
      await this.collections.put(stamped(old, { parent }, stamp));
    });
  }

  /** Deletes a collection. Its pages stay in the library, and collections inside it move up a level. */
  async deleteCollection(id: string): Promise<void> {
    await this.change(async (stamp) => {
      const old = await this.collections.get(id);
      if (!old) return;
      const members = await this.pages.filter((p) => p.collections.includes(id)).toArray();
      await this.putPages(
        members.map((p) => this.edited(p, { collections: p.collections.filter((c) => c !== id) }, stamp)),
        members,
      );
      const highlights = await this.annotations.filter((a) => a.collections.includes(id)).toArray();
      await this.putAnnotations(highlights.map((a) => stamped(a, { collections: a.collections.filter((c) => c !== id) }, stamp)));
      const inside = await this.collections.filter((c) => c.parent === id && c.id !== id).toArray();
      await this.collections.bulkPut(
        // A stored loop could make the new parent the collection itself.
        inside.map((c) => stamped(c, { parent: old.parent === c.id ? null : old.parent }, stamp)),
      );
      await this.collections.put({ ...old, name: '', parent: null, deleted: stamp });
    });
  }

  async blockSite(site: string): Promise<void> {
    await this.changeBlocked((sites) => [...new Set([...sites, site])].sort());
  }

  async unblockSites(gone: readonly string[]): Promise<void> {
    await this.changeBlocked((sites) => sites.filter((s) => !gone.includes(s)));
  }

  /** The blocked sites have functions of their own, as a list read earlier could undo a change made since. */
  async updateSettings(changes: Partial<Omit<Settings, 'blockedSites'>>): Promise<void> {
    await this.change(async () => this.writeMeta('settings', { ...(await this.settings()), ...changes }));
  }

  /** Writes a planned import: all of it, or nothing if anything goes wrong. */
  async applyImport(plan: ImportChanges): Promise<void> {
    if (changesNothing(plan)) return;
    await this.change(async (stamp) => {
      if ((await this.changeCounter()) !== plan.basedOn) throw new LibraryChangedError();
      await this.collections.bulkPut(
        plan.newCollections.map((c) => ({ ...c, stamps: { name: stamp, parent: stamp }, deleted: null })),
      );
      for (const { id, parent } of plan.changedCollections) {
        const old = await this.collections.get(id);
        if (!old || old.deleted !== null) throw new LibraryChangedError();
        await this.collections.put(stamped(old, { parent }, stamp));
      }
      for (const batch of batches(plan.newPages)) {
        const old = await this.pages.bulkGet(batch.map((p) => p.key));
        const next = batch.map(({ key, fields }) => {
          const clean = pageFields(fields);
          return { key, ...clean, stamps: stampAll(clean, stamp), deleted: null };
        });
        await this.putPages(next, old);
      }
      for (const batch of batches(plan.changedPages)) {
        const old = await this.pages.bulkGet(batch.map((p) => p.key));
        const next = batch.map((p, i) => {
          const current = old[i];
          if (!current || current.deleted !== null) throw new LibraryChangedError();
          return this.edited(current, p.changes, stamp);
        });
        await this.putPages(next, old);
      }
      for (const batch of batches(plan.newAnnotations)) {
        await this.putAnnotations(
          batch.map(({ id, fields }) => ({ id, ...fields, stamps: stampAll(fields, stamp), deleted: null })),
        );
      }
      for (const batch of batches(plan.changedAnnotations)) {
        const old = await this.annotations.bulkGet(batch.map((a) => a.id));
        await this.putAnnotations(batch.map(({ changes }, i) => {
          const current = old[i];
          if (!current || current.deleted !== null) throw new LibraryChangedError();
          return stamped<AnnotationRecord>(current, changes, stamp);
        }));
      }
    });
  }

  /**
   * Replaces the whole library, as restoring a backup does: completely, or not at all.
   * Refuses if anything changed since the change counter was `basedOn`, as that would be lost.
   */
  async replaceAll(next: Snapshot, basedOn: number): Promise<void> {
    await this.change(async () => {
      if ((await this.changeCounter()) !== basedOn) throw new LibraryChangedError();
      await Promise.all([this.pages.clear(), this.annotations.clear(), this.collections.clear(), this.searchText.clear(), this.visits.clear()]);
      const counts = new Map<string, number>();
      let latest: Stamp | undefined;
      const seen = (r: { stamps: Record<string, Stamp>; deleted: Stamp | null }) => {
        latest = maxStamp(latest, r.deleted, ...Object.values(r.stamps));
      };
      for (const batch of batches(next.pages)) {
        for (const p of batch) {
          seen(p);
          for (const t of p.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
        }
        await this.pages.bulkPut(batch);
      }
      for (const batch of batches(next.annotations)) {
        batch.forEach(seen);
        await this.annotations.bulkPut(batch);
      }
      // Once at the end: a backup has a page's highlights in many batches.
      await writeSearchText(this.annotations, this.searchText, await annotatedPages(this.annotations));
      next.collections.forEach(seen);
      await this.collections.bulkPut(next.collections);
      await this.writeMeta('tagCounts', counts);
      await this.writeMeta('settings', next.settings);
      // Changes made from now on must count as newer than anything restored. Unlike receiveStamp, this takes
      // stamps from any time: the user's own backup may have been made while the clock was years ahead.
      await this.writeMeta('lastStamp', maxStamp(await this.readMeta<Stamp | null>('lastStamp', null), latest));
    });
  }

  // ---- what visits found (not a change to the library)

  visit(key: string): Promise<Visit | undefined> {
    return this.visits.get(key);
  }

  /** The visits that ended at this page, the latest first. */
  async visitsTo(key: string): Promise<Visit[]> {
    return (await this.visits.where('leadsTo').equals(key).toArray()).sort((a, b) => b.at - a.at);
  }

  /**
   * Stores what a visit to a page found, worked out from what is known, or removes it if that gives null.
   * A page that is no longer saved has none.
   */
  async updateVisit(key: string, next: (known: Visit | undefined) => Omit<Visit, 'key' | 'at'> | null): Promise<void> {
    await this.db.transaction('rw', this.pages, this.visits, async () => {
      const known = await this.visits.get(key);
      const wanted = (await this.getPage(key)) ? next(known) : null;
      if (wanted && wanted === known) return;
      if (wanted) await this.visits.put({ ...wanted, key, at: this.now() });
      else if (known) await this.visits.delete(key);
    });
  }

  /** Kept here and not in memory, as the browser can stop the worker before the tab arrives. */
  async arrival(tabId: number): Promise<Arrival | null> {
    return this.readMeta<Arrival | null>(`${ARRIVAL}${tabId}`, null);
  }

  async setArrival(tabId: number, arrival: Omit<Arrival, 'at'> | null): Promise<void> {
    const name = `${ARRIVAL}${tabId}`;
    if (arrival) await this.writeMeta(name, { ...arrival, at: this.now() } satisfies Arrival);
    else if (await this.meta.get(name)) await this.meta.delete(name);
  }

  /** Tabs get new numbers when the browser starts. */
  async forgetArrivals(): Promise<void> {
    await this.meta.where('name').startsWith(ARRIVAL).delete();
  }

  // ---- backup bookkeeping (not a change to the library)

  /** `misplacedAt` is when a whole file was saved in the wrong folder, if that was the failure. */
  async recordBackupFailure(error: string, misplacedAt: number | null = null): Promise<void> {
    await this.db.transaction('rw', this.meta, async () => {
      await this.writeMeta('backup', { ...(await this.backupStatus()), error, misplacedAt });
    });
  }

  /** Records a finished backup that contains the library as of `change`, read at `startedAt`. */
  async recordBackupSuccess(done: { change: number; startedAt: number; path: string }): Promise<void> {
    await this.db.transaction('rw', this.meta, async () => {
      await this.writeMeta('backup', {
        ...(await this.backupStatus()),
        lastSuccessAt: done.startedAt,
        lastSuccessChange: done.change,
        lastSuccessPath: done.path,
        error: null,
        misplacedAt: null,
      });
      const upToDate = (await this.changeCounter()) === done.change;
      await this.writeMeta('unsavedSince', upToDate ? null : done.startedAt);
    });
  }

  async setAutoBackupFiles(autoFiles: BackupStatus['autoFiles']): Promise<void> {
    await this.db.transaction('rw', this.meta, async () => {
      await this.writeMeta('backup', { ...(await this.backupStatus()), autoFiles });
    });
  }

  // ---- internals

  private async change<T>(work: (stamp: Stamp) => PromiseLike<T>): Promise<T> {
    return this.db.transaction('rw', this.db.tables, async () => {
      const stamp = nextStamp(await this.readMeta<Stamp | null>('lastStamp', null), this.now(), await this.deviceId());
      await this.writeMeta('lastStamp', stamp);
      const result = await work(stamp);
      await this.writeMeta('changes', (await this.changeCounter()) + 1);
      if ((await this.unsavedSince()) === null) await this.writeMeta('unsavedSince', this.now());
      return result;
    });
  }

  private async changeBlocked(next: (sites: string[]) => string[]): Promise<void> {
    await this.change(async () => {
      const settings = await this.settings();
      await this.writeMeta('settings', { ...settings, blockedSites: next(settings.blockedSites) });
    });
  }

  private edited(old: PageRecord, changes: Partial<PageFields>, stamp: Stamp): PageRecord {
    const wanted = pageFields({ ...old, ...changes });
    const stamps = { ...old.stamps };
    for (const f of Object.keys(wanted) as (keyof PageFields)[]) if (!same(wanted[f], old[f])) stamps[f] = stamp;
    return { key: old.key, ...wanted, stamps, deleted: null };
  }

  private tombstone(key: string, stamp: Stamp): PageRecord {
    return { key, ...BLANK_PAGE, stamps: stampAll(BLANK_PAGE, stamp), deleted: stamp };
  }

  /** Writes pages and moves the tag counts from the old versions to the new. */
  private async putPages(next: PageRecord[], old: (PageRecord | undefined)[]): Promise<void> {
    const counts = await this.readMeta<Map<string, number>>('tagCounts', new Map());
    const add = (tag: string, by: number) => {
      const n = (counts.get(tag) ?? 0) + by;
      if (n > 0) counts.set(tag, n);
      else counts.delete(tag);
    };
    for (const p of next) for (const t of p.tags) add(t, 1);
    for (const p of old) for (const t of p?.tags ?? []) add(t, -1);
    await this.pages.bulkPut(next);
    await this.writeMeta('tagCounts', counts);
  }

  /** Writes highlights and brings the search text up to date, also of a page they were on before. */
  private async putAnnotations(next: AnnotationRecord[]): Promise<void> {
    const old = await this.annotations.bulkGet(next.map((a) => a.id));
    await this.annotations.bulkPut(next);
    const pages = [...old, ...next].flatMap((a) => (a ? [a.pageKey] : []));
    await writeSearchText(this.annotations, this.searchText, pages);
  }

  private collectionName(raw: string): string {
    const name = cleanName(raw);
    if (!name) throw new UserError('Give the collection a name.');
    return name;
  }

  /** The collection with this name, created if there is none. Call it inside change(). */
  private async collectionId(rawName: string, stamp: Stamp): Promise<string> {
    const name = this.collectionName(rawName);
    const existing = await this.collectionNamed(name);
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    await this.collections.put({ id, name, parent: null, stamps: { name: stamp, parent: stamp }, deleted: null });
    return id;
  }

  /** Those of `known` that still exist, as one may have been deleted since they were read, and then those named. */
  private async collectionIds(known: readonly string[], names: readonly string[], stamp: Stamp): Promise<string[]> {
    const live = new Set((await this.listCollections()).map((c) => c.id));
    const ids = known.filter((id) => live.has(id));
    for (const name of names) ids.push(await this.collectionId(name, stamp));
    return ids;
  }

  private async collectionNamed(name: string): Promise<CollectionRecord | undefined> {
    const wanted = name.toLowerCase();
    return (await this.listCollections()).find((c) => c.name.toLowerCase() === wanted);
  }

  private async deviceId(): Promise<string> {
    const known = await this.readMeta<string | null>('deviceId', null);
    if (known) return known;
    const id = newDeviceId();
    await this.writeMeta('deviceId', id);
    return id;
  }

  private async readMeta<T>(name: string, fallback: T): Promise<T> {
    const row = await this.meta.get(name);
    return row === undefined ? fallback : (row.value as T);
  }

  private async writeMeta(name: string, value: unknown): Promise<void> {
    await this.meta.put({ name, value });
  }
}

export const changesNothing = (plan: ImportChanges): boolean =>
  [plan.newPages, plan.changedPages, plan.newAnnotations, plan.changedAnnotations, plan.newCollections, plan.changedCollections]
    .every((list) => list.length === 0);

export function* batches<T>(rows: readonly T[], size = BATCH): Generator<T[]> {
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}

