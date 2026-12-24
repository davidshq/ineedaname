import { normalizeUrl, storableUrl } from './normalize';

/** The address if it is safe to use as a link (http or https), otherwise null. */
export function webAddress(raw: string): string | null {
  return normalizeUrl(raw) === null ? null : raw;
}

/** A tab's address without a sign-in token that a site left after the #. Ordinary anchors are kept. */
export function addressToSave(raw: string): string {
  return /[#&?/](?:access_token|id_token|refresh_token|token|code|state)=/i.test(raw.slice(raw.indexOf('#'))) && raw.includes('#')
    ? storableUrl(raw)
    : raw;
}
