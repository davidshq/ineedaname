// Began as a copy from the Seen extension (know-everything, commit 1f445a4, extension/src/url/normalize.ts). The two are separate now: change this one freely.
/**
 * URL normalization: reduces a page URL to a stable key (spec: url-matching).
 *
 * Rules, applied in order:
 *  - only http and https URLs are markable; everything else has no key
 *  - scheme is dropped (http and https are equivalent), host is lowercased,
 *    a leading "www." is removed, default ports are removed, userinfo is removed
 *  - the fragment is removed, except a route fragment ("#/inbox", "#!/inbox")
 *    which is kept because hash-routed single-page apps use it to name pages;
 *    plain anchors ("#history"), text fragments ("#:~:text=...") and fragments
 *    carrying credentials ("access_token=...") never reach the key
 *  - a trailing slash is removed from the path; the root path is empty
 *  - tracking query parameters are removed (see TRACKING_PARAMS)
 *  - remaining query parameters are sorted by name
 *
 * Extending the tracking list: add the lowercase parameter name to
 * TRACKING_PARAMS (exact match) or the prefix to TRACKING_PREFIXES. Unknown
 * parameters are kept, which fails safe by treating pages as distinct. If the
 * rules change in a way that alters existing keys, bump KEY_VERSION and add a
 * rekey migration to the store.
 */

export const KEY_VERSION = 2;

/** Exact (lowercase) query parameter names that never identify a page. */
export const TRACKING_PARAMS: readonly string[] = [
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'twclid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  '_ga',
  '_gl',
];

/** Lowercase prefixes of tracking query parameters. */
export const TRACKING_PREFIXES: readonly string[] = ['utm_'];

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return TRACKING_PARAMS.includes(lower) || TRACKING_PREFIXES.some((p) => lower.startsWith(p));
}

/** Fragment parameters that carry credentials; such a fragment is never stored. */
export const SECRET_FRAGMENT = /(?:^|[#&?/])(?:access_token|id_token|refresh_token|token|code|state)=/i;

/** The part of a URL fragment that belongs in the key, or '' if none. */
function routeFragment(hash: string): string {
  // Drop a trailing text directive such as "#/a:~:text=x".
  const body = hash.replace(/^#/, '').split(':~:')[0] ?? '';
  if (!body.startsWith('/') && !body.startsWith('!')) return '';
  if (SECRET_FRAGMENT.test(body)) return '';
  const route = body.length > 1 && body.endsWith('/') ? body.slice(0, -1) : body;
  return route === '/' || route === '!' ? '' : `#${route}`;
}

/** Returns the page key for a URL, or null if the URL is unmarkable. */
export function normalizeUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname) return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const port = url.port ? `:${url.port}` : '';

  let path = url.pathname;
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  if (path === '/') path = '';

  const kept = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (!isTrackingParam(name)) kept.append(name, value);
  }
  kept.sort();
  const query = kept.toString();

  return `${host}${port}${path}${query ? `?${query}` : ''}${routeFragment(url.hash)}`;
}

/**
 * The URL as it should be stored on a mark: the same page, but with the
 * fragment reduced to the part that belongs in the key, so credentials in a
 * fragment are never written to disk or exported. Unparseable input is returned as is.
 */
export function storableUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = routeFragment(url.hash);
    return url.href;
  } catch {
    return raw;
  }
}

/** True if the URL can be marked (http or https and parseable). */
export function isMarkable(raw: string): boolean {
  return normalizeUrl(raw) !== null;
}
