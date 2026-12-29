/** Which saved page a tab stands for, and what a visit to it found. */
import type { Library } from '../store/library';
import type { PageRecord, Visit } from '../store/types';
import { archivedAddress } from '../url/archive';
import { normalizeUrl } from '../url/normalize';
import { blockedBy } from '../url/site';

/** How long a tab can be on its way before what is known about it is too old to use. */
const ON_ITS_WAY = 60_000;

export interface Stand {
  page: PageRecord;
  /** At its own address, moved to this one, or an archived copy. */
  as: 'itself' | 'moved' | 'copy';
  /** Whether the tab is known to hold this page. Otherwise a saved address has led here, but to none of its highlights so far. */
  sure: boolean;
}

/**
 * The saved page that a tab stands for, or null. Everything that shows or changes the highlights of a tab asks this, so
 * that all of it is about the same page.
 */
export async function pageForTab(library: Library, tab: { id: number | undefined; url: string }): Promise<Stand | null> {
  const key = normalizeUrl(tab.url);
  if (key === null) return null;
  const { blockedSites } = await library.settings();
  const allowed = (page: PageRecord | undefined) => (page && !blockedBy(page.url, blockedSites).length ? page : undefined);

  const own = await library.getPage(key);
  if (own) return { page: own, as: 'itself', sure: true };

  const copied = normalizeUrl(archivedAddress(tab.url) ?? '');
  const original = copied === null ? undefined : allowed(await library.getPage(copied));
  if (original) return { page: original, as: 'copy', sure: true };

  const visits = (await library.visitsTo(key)).filter((v) => !v.dismissed);
  const arrival = tab.id === undefined ? null : await library.arrival(tab.id);
  if (arrival?.to === key) {
    const known = await library.visit(arrival.key);
    const dismissed = known?.leadsTo === key && known.dismissed;
    const page = dismissed ? undefined : allowed(await library.getPage(arrival.key));
    if (page) return { page, as: 'moved', sure: known?.leadsTo === key && known.found > 0 };
  }
  for (const { key: from, found } of visits) {
    const page = found > 0 ? allowed(await library.getPage(from)) : undefined;
    if (page) return { page, as: 'moved', sure: true };
  }
  return null;
}

/** A tab starts to load an address. */
export async function noteStart(library: Library, tabId: number, url: string): Promise<void> {
  const key = normalizeUrl(url);
  const page = key === null ? undefined : await library.getPage(key);
  await library.setArrival(tabId, page && key !== null ? { key, to: null } : null);
}

/** A tab has arrived at an address, sent there by the site if `redirected`. */
export async function noteArrival(library: Library, tabId: number, url: string, redirected: boolean, now: number): Promise<void> {
  const arrival = await library.arrival(tabId);
  if (!arrival) return;
  const to = normalizeUrl(url);
  const page = await library.getPage(arrival.key);
  const { blockedSites } = await library.settings();
  const fresh = arrival.to === null && now - arrival.at < ON_ITS_WAY;
  if (!redirected || !fresh || !page || to === null || to === arrival.key || [url, page.url].some((u) => blockedBy(u, blockedSites).length)) {
    return library.setArrival(tabId, null);
  }
  await library.setArrival(tabId, { key: arrival.key, to });
  await library.updateVisit(arrival.key, (known) => movedTo(known, { to, address: url, status: null, found: null }));
}

const isError = (status: number | null): status is number => status !== null && status >= 400;
const isGone = (status: number | null) => status === 404 || status === 410;
const stateOf = (status: number) => (isGone(status) ? 'gone' : 'refused');

type Finding = Omit<Visit, 'key' | 'at'>;

function movedTo(known: Visit | undefined, now: { to: string; address: string; status: number | null; found: number | null }): Finding {
  const before = known?.leadsTo === now.to ? known : undefined;
  // Finding nothing this time does not undo that they were there. The page may have failed to load its text.
  const found = now.found || before?.found || 0;
  // The way to where the highlights are is worth more than a detour, for example to a sign-in page.
  if (known && !before && known.found > 0 && found === 0 && !isGone(now.status)) return known;
  const { to: leadsTo, address, status } = now;
  return isError(status)
    ? { state: stateOf(status), status, leadsTo, address, found, dismissed: before?.dismissed ?? false }
    : { state: 'moved', status: null, leadsTo, address, found, dismissed: before?.dismissed ?? false };
}

/** What a page says about itself: the status it was loaded with, and how many highlights are on it. */
export interface Look {
  status: number | null;
  found: number;
  /** It has stopped looking, so what was not found is missing. */
  finished: boolean;
}

/** Stores what a visit found if something is wrong, and forgets what was wrong before if nothing is. */
export async function noteLook(library: Library, tab: { id: number | undefined; url: string }, look: Look): Promise<void> {
  const stand = await pageForTab(library, tab);
  if (!stand || stand.as === 'copy') return;
  const { key } = stand.page;
  const total = (await library.annotationsFor(key)).filter((a) => a.quote).length;
  const found = Math.min(look.found, total);
  const { status, finished } = look;
  if (stand.as === 'moved') {
    const to = normalizeUrl(tab.url);
    if (to !== null && (found > 0 || finished || isError(status))) await library.updateVisit(key, (known) => movedTo(known, { to, address: tab.url, status, found }));
    return;
  }
  /** Where the address led before still counts, and so does what the user said about it. */
  const nowIs = (state: Visit['state'], status: number | null) => library.updateVisit(key, (known) => {
    const { leadsTo = null, address = null, found = 0, dismissed = false } = known ?? {};
    return { state, status, leadsTo, address, found, dismissed };
  });
  if (isError(status)) await nowIs(stateOf(status), status);
  else if (found > 0 || total === 0) await forget(library, key);
  else if (finished) await nowIs('none-found', null);
}

/** An ordinary visit writes nothing. */
async function forget(library: Library, key: string): Promise<void> {
  if (await library.visit(key)) await library.updateVisit(key, () => null);
}
