/** A site is a host name without "www.". Turning one off covers every name below it. */

/** The site of an address or of something the user typed, or null if it is not one. */
export function siteOf(raw: string): string | null {
  const typed = raw.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/\.$/, '').replace(/^www\.(?=.*\.)/, '');
  // The browser reads a bare number as an address, so the dot must have been typed.
  const isSite = host === 'localhost' || host.startsWith('[') || (typed.includes('.') && /^[^.]+(\.[^.]+)+$/.test(host));
  return isSite ? host : null;
}

/** Those of the blocked sites that cover this address. */
export function blockedBy(address: string, blockedSites: readonly string[]): string[] {
  const host = siteOf(address);
  return host === null ? [] : blockedSites.filter((site) => host === site || host.endsWith(`.${site}`));
}
