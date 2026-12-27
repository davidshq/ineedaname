import { SECRET_FRAGMENT, normalizeUrl, storableUrl } from './normalize';

/** The address if it is safe to use as a link (http or https), otherwise null. */
export function webAddress(raw: string): string | null {
  return normalizeUrl(raw) === null ? null : raw;
}

/** A tab's address without a sign-in token that a site left after the #. Ordinary anchors are kept. */
export function addressToSave(raw: string): string {
  const at = raw.indexOf('#');
  return at >= 0 && SECRET_FRAGMENT.test(raw.slice(at)) ? storableUrl(raw) : raw;
}
