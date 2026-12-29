/**
 * What the script on a web page and the worker say to each other. That script shares its process with the site, so the
 * worker checks what comes from it and does not take its word for which page it is on.
 */
import { UserError, explain } from '../errors';
import type { Library } from '../store/library';
import type { AnnotationRecord } from '../store/types';
import { addressToSave } from '../url/address';
import { archiveLink } from '../url/archive';
import { normalizeUrl } from '../url/normalize';
import { blockedBy } from '../url/site';
import { noteLook, pageForTab, type Look, type Stand } from '../visits/visits';
import { isSelector, type StoredSelector } from './selector';

/** From a page to the worker. `address` is where the script was when it asked. */
export type PageMessage =
  | { type: 'page-highlights'; address: string }
  | { type: 'add-highlight'; address: string; quote: string; selector: StoredSelector }
  | { type: 'remove-highlight'; address: string; id: string }
  | { type: 'place-highlight'; address: string; id: string; selector: StoredSelector }
  | ({ type: 'looked'; address: string } & Look)
  /** The page is the saved one, at a new address, or it is not. */
  | { type: 'use-address'; address: string }
  | { type: 'not-same-page'; address: string };

/** From the worker to the page in a tab. */
export type TabMessage = { type: 'look-again' } | { type: 'highlight-selection' } | { type: 'open-panel' };

/** What a page is told about a highlight. */
export interface PageHighlight {
  id: string;
  quote: string;
  note: string;
  createdAt: number | null;
  /** Null if nothing is known about its place, or only in the layout of another tool. */
  selector: StoredSelector | null;
  /** Whether its place can be stored once it is found. */
  unplaced: boolean;
}

/** The saved page that a tab stands for. */
export interface SavedPage {
  as: Stand['as'];
  address: string;
  /** A link to an archived copy. */
  archive: string | null;
}

export interface PageAnswers {
  'page-highlights': { blocked: boolean; highlights: PageHighlight[]; saved: SavedPage | null };
  'add-highlight': { id: string; savedPage: boolean };
  'remove-highlight': null;
  'place-highlight': null;
  'looked': null;
  'use-address': null;
  'not-same-page': null;
}
export type Answer<T> = { done: T } | { error: string };

type Row = Record<string, unknown>;

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

export function readPageMessage(v: unknown): PageMessage | null {
  if (typeof v !== 'object' || v === null) return null;
  const { type, address, id, quote, selector, status, found, finished } = v as Row;
  if (typeof address !== 'string') return null;
  switch (type) {
    case 'page-highlights': return { type, address };
    case 'add-highlight': return typeof quote === 'string' && isSelector(selector) ? { type, address, quote, selector } : null;
    case 'remove-highlight': return typeof id === 'string' ? { type, address, id } : null;
    case 'place-highlight': return typeof id === 'string' && isSelector(selector) ? { type, address, id, selector } : null;
    case 'looked': return (status === null || isCount(status)) && isCount(found) && typeof finished === 'boolean' ? { type, address, status, found, finished } : null;
    case 'use-address':
    case 'not-same-page': return { type, address };
    default: return null;
  }
}

const DOING: Record<PageMessage['type'], string> = {
  'page-highlights': 'reading the highlights', 'add-highlight': 'highlighting', 'remove-highlight': 'removing the highlight', 'place-highlight': 'storing its place',
  'looked': 'storing what the visit found', 'use-address': 'changing the address', 'not-same-page': 'storing your answer',
};

/** By date, with undated ones first, and then by place in the imported file. */
export const inOrder = (a: AnnotationRecord, b: AnnotationRecord) =>
  (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.original?.place ?? 0) - (b.original?.place ?? 0);

const forPage = (a: AnnotationRecord, canPlace: boolean): PageHighlight => ({
  id: a.id, quote: a.quote, note: a.note, createdAt: a.createdAt, selector: isSelector(a.selector) ? a.selector : null, unplaced: canPlace && a.selector === null,
});

/**
 * Answers a page. `tab` is what the browser says is open there. `changed` is told the keys of pages whose saved state
 * or highlights changed.
 */
export async function answerPage(
  library: Library, message: PageMessage, tab: { id: number | undefined; url: string; title: string }, changed: (...keys: string[]) => void,
): Promise<Answer<PageAnswers[keyof PageAnswers]>> {
  try {
    const key = normalizeUrl(tab.url);
    if (key === null || normalizeUrl(message.address) !== key) throw new UserError('This page has changed its address. Try again.');
    const blocked = blockedBy(tab.url, (await library.settings()).blockedSites).length > 0;
    if (message.type === 'page-highlights') {
      const stand = blocked ? null : await pageForTab(library, tab);
      if (!stand) return { done: { blocked, highlights: [], saved: null } };
      const { page, as } = stand;
      const highlights = (await library.annotationsFor(page.key)).filter((a) => a.quote).sort(inOrder).map((a) => forPage(a, as === 'itself'));
      return { done: { blocked, highlights, saved: { as, address: page.url, archive: archiveLink(page.url, page.savedAt) } } };
    }
    if (blocked) throw new UserError('Highlighting is off for this site.');
    const stand = await pageForTab(library, tab);
    /** The page that highlights made here belong to. */
    const saved = stand?.sure ? stand.page : null;
    switch (message.type) {
      case 'add-highlight': {
        const { quote, selector } = message;
        const { id, savedPage } = await library.addHighlight({ url: saved?.url ?? addressToSave(tab.url), title: tab.title, quote, selector });
        changed(saved?.key ?? key);
        return { done: { id, savedPage } };
      }
      case 'remove-highlight':
        if (stand) {
          await library.removeHighlight(stand.page.key, message.id);
          changed(stand.page.key);
        }
        return { done: null };
      case 'place-highlight':
        // Nothing that is shown changes, so nobody is told.
        await library.setSelector(key, message.id, message.selector);
        return { done: null };
      case 'looked':
        await noteLook(library, tab, message);
        return { done: null };
      case 'use-address': {
        if (stand?.as === 'itself') throw new UserError('This address is already in your library.');
        if (stand?.as !== 'moved' || !stand.sure) throw new UserError('That page is no longer in your library.');
        changed(stand.page.key, await library.editPage(stand.page.key, { url: addressToSave(tab.url) }));
        return { done: null };
      }
      case 'not-same-page':
        if (stand?.as === 'moved') {
          await library.updateVisit(stand.page.key, (known) => (known?.leadsTo === key ? { ...known, dismissed: true } : known ?? null));
          changed(stand.page.key);
        }
        return { done: null };
    }
  } catch (error) {
    return { error: explain(error, DOING[message.type]) };
  }
}
