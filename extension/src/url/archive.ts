/** Copies in the Internet Archive. Nothing here sends anything: the user opens the link, or does not. */
import { storableUrl } from './normalize';
import { webAddress } from './address';

/** A link to the copy closest to a day, or to the latest. The archive finds the closest itself. Null if the address is not on the web. */
export function archiveLink(address: string, savedAt: number | null): string | null {
  if (webAddress(address) === null) return null;
  const day = savedAt === null ? '' : `${new Date(savedAt).toISOString().slice(0, 10).replaceAll('-', '')}/`;
  return `https://web.archive.org/web/${day}${storableUrl(address)}`;
}

/** The address that an archived copy is of, or null if this is not the address of one. */
export function archivedAddress(address: string): string | null {
  const inner = /^https?:\/\/web\.archive\.org\/web\/\d{1,14}(?:[a-z]{2}_)?\/(.+)$/.exec(address)?.[1];
  if (!inner) return null;
  return webAddress(/^https?:\/\//.test(inner) ? inner : `http://${inner}`);
}
