import type { StoredSelector } from '../highlight/selector';
import type { Stamp } from './hlc';

/** What the user can see and change about a saved page. */
export interface PageFields {
  url: string;
  title: string;
  description: string;
  tags: string[];
  /** Collection ids. */
  collections: string[];
  private: boolean;
  /** 1 while waiting to be read. A number because IndexedDB cannot index booleans. */
  inbox: 0 | 1;
  /** Milliseconds since 1970, or null when an import did not say. */
  savedAt: number | null;
  /** When the page was put in each collection, by collection id. Only where known. */
  collectionDates: Record<string, number>;
  /** In the order the page gives them. */
  authors: string[];
  /** The site, journal or paper that published the page. */
  publication: string;
  publishedAt: number | null;
  /** When the page was read for its publication details, as citations need. */
  accessedAt: number | null;
  /** Address of the page's preview image, or empty. Never load it: that would tell the site. */
  previewUrl: string;
}

/** What the user fills in when saving or editing a page. */
export type EnteredFields = Pick<PageFields, 'url' | 'title' | 'description' | 'tags' | 'collections' | 'private'>;

/** Names of further collections for a page. Those that do not exist are created together with the change to the page, or not at all. */
export interface NewCollections {
  newCollections?: readonly string[];
}

export interface PageRecord extends PageFields {
  /** Normalized address (src/url/normalize.ts). */
  key: string;
  /** When each field last changed. Unused until sync, but recorded from the start. */
  stamps: Record<keyof PageFields, Stamp>;
  /** Set on a deletion record, whose other fields are blank. */
  deleted: Stamp | null;
}

export interface AnnotationFields {
  pageKey: string;
  /** Highlighted text, as plain text. Empty for a note about the whole page. */
  quote: string;
  note: string;
  color: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  /** Position data for drawing the highlight later, exactly as its source wrote it. */
  selector: unknown;
  source: string;
  /**
   * What its source had and the other fields do not: the markup, when quote or note was converted from HTML, which
   * must never be rendered, and its place among the highlights of the page. In a deletion record, `removed` says that
   * the user removed this highlight by itself, not with its page, so that an import leaves it out.
   */
  original: { quote?: string; note?: string; place?: number; removed?: true } | null;
  /** Ids of collections the highlight itself is in, whether or not its page is. */
  collections: string[];
}

export interface AnnotationRecord extends AnnotationFields {
  id: string;
  stamps: Record<keyof AnnotationFields, Stamp>;
  deleted: Stamp | null;
}

export interface CollectionRecord {
  id: string;
  name: string;
  /** Id of the collection this one is inside, or null at the top level. Read it through tree.ts. */
  parent: string | null;
  stamps: { name: Stamp; parent: Stamp };
  deleted: Stamp | null;
}

export interface Settings {
  privateByDefault: boolean;
  autoBackup: boolean;
  /** Sites where highlighting is off (src/url/site.ts). */
  blockedSites: string[];
}

export const DEFAULT_SETTINGS: Settings = { privateByDefault: true, autoBackup: true, blockedSites: [] };

/** A highlight that the user makes on a page, with what is needed to save that page. */
export interface NewHighlight {
  url: string;
  title: string;
  quote: string;
  selector: StoredSelector;
}

export interface LibraryData {
  pages: PageRecord[];
  annotations: AnnotationRecord[];
  collections: CollectionRecord[];
}

/**
 * What the last visit to a saved page found, kept only if something was wrong. It belongs to this browser, so it is not
 * backed up: visiting the page finds it again.
 */
export interface Visit {
  /** The saved page. */
  key: string;
  at: number;
  /** Gone for 404 and 410 only. Any other error says little about whether the page still exists. */
  state: 'gone' | 'refused' | 'moved' | 'none-found';
  /** The error that the site answered with, or null. */
  status: number | null;
  /** The key and address that the saved address led to, on this visit or an earlier one, or null. */
  leadsTo: string | null;
  address: string | null;
  /** How many of its highlights were at that address when some were last found there. */
  found: number;
  /** The user said that the address it leads to is another page. */
  dismissed: boolean;
}

/** A tab that is on its way from a saved address, or has arrived from one somewhere else. */
export interface Arrival {
  /** The saved page. */
  key: string;
  at: number;
  /** The key of the address that it was redirected to, or null while it is on its way. */
  to: string | null;
}

/** Everything a backup holds, deletion records included. */
export interface Snapshot extends LibraryData {
  settings: Settings;
}

export interface AutoBackupFile {
  downloadId: number;
  /** Full path, as Chrome reported it. */
  path: string;
  at: number;
}

/** About this browser's backups, so it is not itself backed up. */
export interface BackupStatus {
  lastSuccessAt: number | null;
  /** Value of the change counter the last successful backup contains. */
  lastSuccessChange: number;
  lastSuccessPath: string | null;
  /** Why the latest attempt failed, or null if it succeeded. */
  error: string | null;
  /** When the latest attempt saved a whole file in the wrong folder, or null if it did not. */
  misplacedAt: number | null;
  autoFiles: AutoBackupFile[];
}

export const NO_BACKUPS: BackupStatus = {
  lastSuccessAt: null,
  lastSuccessChange: 0,
  lastSuccessPath: null,
  error: null,
  misplacedAt: null,
  autoFiles: [],
};
