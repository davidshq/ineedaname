/**
 * What the script on a web page and the worker say to each other. That script shares its process with the site, so the
 * worker checks what comes from it and does not take its word for which page it is on.
 */
import { UserError, explain } from '../errors';
import type { Library } from '../store/library';
import type { AnnotationRecord } from '../store/types';
import { addressToSave } from '../url/address';
import { normalizeUrl } from '../url/normalize';
import { blockedBy } from '../url/site';
import { isSelector, type StoredSelector } from './selector';

/** From a page to the worker. `address` is where the script was when it asked. */
export type PageMessage =
  | { type: 'page-highlights'; address: string }
  | { type: 'add-highlight'; address: string; quote: string; selector: StoredSelector }
  | { type: 'remove-highlight'; address: string; id: string }
  | { type: 'place-highlight'; address: string; id: string; selector: StoredSelector };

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

export interface PageAnswers {
  'page-highlights': { blocked: boolean; highlights: PageHighlight[] };
  'add-highlight': { id: string; savedPage: boolean };
  'remove-highlight': null;
  'place-highlight': null;
}
export type Answer<T> = { done: T } | { error: string };

type Row = Record<string, unknown>;

export function readPageMessage(v: unknown): PageMessage | null {
  if (typeof v !== 'object' || v === null) return null;
  const { type, address, id, quote, selector } = v as Row;
  if (typeof address !== 'string') return null;
  switch (type) {
    case 'page-highlights': return { type, address };
    case 'add-highlight': return typeof quote === 'string' && isSelector(selector) ? { type, address, quote, selector } : null;
    case 'remove-highlight': return typeof id === 'string' ? { type, address, id } : null;
    case 'place-highlight': return typeof id === 'string' && isSelector(selector) ? { type, address, id, selector } : null;
    default: return null;
  }
}

/** By date, with undated ones first, and then by place in the imported file. */
export const inOrder = (a: AnnotationRecord, b: AnnotationRecord) =>
  (a.createdAt ?? 0) - (b.createdAt ?? 0) || (a.original?.place ?? 0) - (b.original?.place ?? 0);

const forPage = (a: AnnotationRecord): PageHighlight => ({
  id: a.id, quote: a.quote, note: a.note, createdAt: a.createdAt, selector: isSelector(a.selector) ? a.selector : null, unplaced: a.selector === null,
});

/**
 * Answers a page. `tab` is what the browser says is open there. `changed` is told the key of a page whose saved state
 * or highlights changed.
 */
export async function answerPage(
  library: Library, message: PageMessage, tab: { url: string; title: string }, changed: (key: string) => void,
): Promise<Answer<PageAnswers[keyof PageAnswers]>> {
  try {
    const key = normalizeUrl(tab.url);
    if (key === null || normalizeUrl(message.address) !== key) throw new UserError('This page has changed its address. Try again.');
    const blocked = blockedBy(tab.url, (await library.settings()).blockedSites).length > 0;
    if (message.type === 'page-highlights') {
      const highlights = blocked ? [] : (await library.annotationsFor(key)).filter((a) => a.quote).sort(inOrder).map(forPage);
      return { done: { blocked, highlights } };
    }
    if (blocked) throw new UserError('Highlighting is off for this site.');
    switch (message.type) {
      case 'add-highlight': {
        const { quote, selector } = message;
        const { id, savedPage } = await library.addHighlight({ url: addressToSave(tab.url), title: tab.title, quote, selector });
        changed(key);
        return { done: { id, savedPage } };
      }
      case 'remove-highlight':
        await library.removeHighlight(key, message.id);
        changed(key);
        return { done: null };
      case 'place-highlight':
        // Nothing that is shown changes, so nobody is told.
        await library.setSelector(key, message.id, message.selector);
        return { done: null };
    }
  } catch (error) {
    return { error: explain(error, message.type === 'remove-highlight' ? 'removing the highlight' : 'highlighting') };
  }
}
