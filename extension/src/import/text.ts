const NAMED = new Map(Object.entries({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', bull: '\u2022', middot: '\u00b7',
}));

/** Decodes numeric and common named entities. Unknown ones stay as written, so nothing is lost. */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (whole, dec, hex, name) => {
    if (name) return NAMED.get(String(name)) ?? whole;
    const code = dec ? Number(dec) : parseInt(String(hex), 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const BLOCK = /^(?:address|article|aside|blockquote|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tr|ul)$/i;
const TAG = /<!--.*?-->|<\/?([a-z][a-z0-9-]*)(?:\s(?:"[^"]*"|'[^']*'|[^'">])*)?\/?>/gis;

/** True if the text contains at least one closed or self-contained HTML tag. */
export function looksLikeHtml(text: string): boolean {
  return /<([a-z][a-z0-9]*)\b[^>]*>.*<\/\1>|<(?:br|hr|img)\b[^>]*>/is.test(text);
}

/** Readable plain text from markup. The result is text: it must never be used as HTML. */
export function htmlToText(html: string): string {
  const spaced = html.replace(TAG, (_tag, name: string | undefined) => {
    if (!name) return '';
    if (/^br$/i.test(name)) return '\n';
    if (/^t[dh]$/i.test(name)) return ' ';
    return BLOCK.test(name) ? '\n' : '';
  });
  return decodeEntities(spaced)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Styles and scripts with what is in them, tags such as Word's <o:p>, and a tag with an attribute that the end cut off. */
const NOT_TEXT = /<(style|script)\b[^>]*>.*?<\/\1>|<\/?[a-z]+:[a-z]+(?:\s[^>]*)?\/?>|<[a-z][a-z0-9-]*\s+[a-z-]+=[^>]*$/gis;

/**
 * Readable plain text from a source that always gives HTML, so that entities count even where there are no tags.
 * Without tags, the line breaks are kept as they are. The result must never be used as HTML.
 */
export function fragmentToText(html: string): string {
  const rest = html.replace(NOT_TEXT, '');
  return rest.search(TAG) >= 0 ? htmlToText(rest) : decodeEntities(rest).trim();
}
