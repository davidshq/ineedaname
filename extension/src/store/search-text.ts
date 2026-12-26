/**
 * One row for each page that has highlights, with what the library page needs to list and search it without
 * loading them. writeSearchText is the only code that writes these rows. They are not in backups.
 */
import type { Table } from 'dexie';
import type { AnnotationRecord } from './types';

export interface SearchTextRow {
  /** The page's key. */
  key: string;
  /** Number of highlights and notes. */
  count: number;
  /** Their text in lowercase. */
  text: string;
  /** Ids of the collections that any of them is in. */
  collections: string[];
}

export const annotationText = (a: AnnotationRecord) => `${a.quote}\n${a.note}`.toLowerCase();

/** The row for a page with these highlights, none of them deleted. */
export const searchTextRow = (key: string, live: AnnotationRecord[]): SearchTextRow => ({
  key,
  count: live.length,
  text: live.map(annotationText).join('\n'),
  collections: [...new Set(live.flatMap((a) => a.collections))],
});

const PAGES_AT_ONCE = 500;

/**
 * Makes the rows of these pages again from their stored highlights. Call it in the transaction that changed
 * those: a row that is out of step hides a page from search without a sign.
 */
export async function writeSearchText(
  annotations: Table<AnnotationRecord, string>,
  searchText: Table<SearchTextRow, string>,
  pageKeys: Iterable<string>,
): Promise<void> {
  const keys = [...new Set(pageKeys)];
  for (let i = 0; i < keys.length; i += PAGES_AT_ONCE) {
    const some = keys.slice(i, i + PAGES_AT_ONCE);
    const found = await Promise.all(some.map((key) => annotations.where('pageKey').equals(key).toArray()));
    const rows = some.map((key, n) => searchTextRow(key, (found[n] ?? []).filter((a) => a.deleted === null)));
    await searchText.bulkPut(rows.filter((r) => r.count > 0));
    await searchText.bulkDelete(rows.filter((r) => r.count === 0).map((r) => r.key));
  }
}

/** Every page key that a highlight has. */
export const annotatedPages = async (annotations: Table<AnnotationRecord, string>): Promise<string[]> =>
  (await annotations.orderBy('pageKey').uniqueKeys()).map(String);
