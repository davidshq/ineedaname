/** What the user is told about a saved page that moved, is gone, or no longer holds its highlights. */
import type { Visit } from '../store/types';
import { count, day } from '../ui/dom';

export interface Notice {
  /** For the collapsed panel. */
  short: string;
  text: string;
  /** Offer to use this address for the saved page. */
  offer: boolean;
  /** Link to an archived copy. */
  archive: boolean;
}

export interface Shown {
  as: 'itself' | 'moved' | 'copy';
  /** Where the page is saved. */
  address: string;
  status: number | null;
  found: number;
  total: number;
  finished: boolean;
}

const none = (total: number, where: string) => (total === 1 ? `Its highlight is not ${where}` : `None of its ${total.toLocaleString()} highlights are ${where}`);

/** What to say above the highlights of a page, or null if all is well or it is too early to tell. */
export function noticeFor({ as, address, status, found, total, finished }: Shown): Notice | null {
  const nothing = found === 0 && finished;
  if (as === 'copy') {
    return { short: 'Archived copy', text: `This is an archived copy of a page you saved.${nothing ? ` ${none(total, 'on it')}.` : ''}`, offer: false, archive: false };
  }
  if (status === 404 || status === 410) {
    return { short: 'Page gone', text: `This page is gone. The site answered ${status}. What you highlighted is kept here and in your library.`, offer: false, archive: true };
  }
  if (status !== null && status >= 400) {
    return { short: 'Page not shown', text: `The site did not show this page. It answered ${status}. That may be temporary, or you may need to sign in.`, offer: false, archive: true };
  }
  if (as === 'moved' && found > 0) {
    const here = total === 1 ? 'Its highlight is here' : `${found === total ? 'All' : `${found.toLocaleString()} of`} its ${count(total, 'highlight')} are here`;
    return { short: 'Saved under another address', text: `You saved this page under another address. ${here}. The saved address: ${address}`, offer: true, archive: false };
  }
  if (!nothing) return null;
  if (as === 'moved') {
    return { short: 'Saved address leads here', text: `The address you saved now leads here. ${none(total, 'on this page')}. The saved address: ${address}`, offer: false, archive: true };
  }
  return { short: 'Page has changed', text: `${none(total, 'on this page now')}. It may have been replaced, or you may need to sign in.`, offer: false, archive: true };
}

/** One sentence for the library. */
export function visitNote({ at, state, status, address }: Visit): string {
  const found = {
    gone: `this page was gone (${status})`,
    refused: `the site did not show this page (${status})`,
    moved: `this address led to another: ${address}`,
    'none-found': 'none of its highlights were on the page',
  };
  // No full stop after an address, as it would look like a part of it.
  return `On your last visit, ${day(at)}, ${found[state]}${state === 'moved' ? '' : '.'}`;
}
