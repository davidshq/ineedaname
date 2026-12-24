/**
 * Reads the Netscape bookmark format written by Diigo and by browsers.
 *
 * This is a small dedicated reader, not an HTML parser, because exporters do
 * not escape properly: Diigo writes titles such as "The <INPUT> element" and
 * addresses containing quotes, which an HTML parser would cut short.
 */
import { decodeEntities } from './text';
import type { ImportEntry } from './plan';

const ATTRIBUTES = 'HREF|ADD_DATE|LAST_VISIT|LAST_MODIFIED|PRIVATE|TAGS|ICON|ICON_URI|SHORTCUTURL|LAST_CHARSET|FEEDURL|WEBSLICE|PERSONAL_TOOLBAR_FOLDER|UNFILED_BOOKMARKS_FOLDER|TOREAD|ID';
/** A value runs to the quote that is followed by another known attribute, or by the end of the tag. */
const ATTRIBUTE = new RegExp(`(${ATTRIBUTES})="(.*?)"(?=\\s+(?:${ATTRIBUTES})=|\\s*$)`, 'gis');
const TOKEN = /<DT>\s*<A\s([^>]*)>(.*?)<\/A>|<DT>\s*<H3([^>]*)>(.*?)<\/H3>|<DL>|<\/DL>|<DD>(.*?)(?=<DT>|<\/?DL>|$)/gis;

export function isBookmarksFile(text: string): boolean {
  return /^\uFEFF?\s*<!DOCTYPE\s+NETSCAPE-Bookmark-file-1/i.test(text);
}

function attributes(raw: string): Map<string, string> {
  return new Map([...raw.matchAll(ATTRIBUTE)].map((m) => [(m[1] ?? '').toUpperCase(), decodeEntities(m[2] ?? '')]));
}

/** Seconds since 1970, as milliseconds. Some exporters write milliseconds or microseconds instead. */
function readDate(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  let n = Number(raw);
  if (n === 0) return null;
  while (n > 1e11) n /= 1000;
  return Math.round(n * 1000);
}

export function readBookmarks(text: string): ImportEntry[] {
  const entries: ImportEntry[] = [];
  /** One item per open <DL>; null for a list that is not a folder. */
  const folders: (string | null)[] = [];
  let heading: string | null = null;
  let last: ImportEntry | null = null;

  for (const m of text.matchAll(TOKEN)) {
    const [token, link, title, folderAttrs, folder, description] = m;
    if (link !== undefined) {
      const a = attributes(link);
      const path = folders.filter((f) => f !== null);
      const isPrivate = a.get('PRIVATE');
      last = {
        url: (a.get('HREF') ?? '').trim(),
        title: decodeEntities(title ?? '').trim(),
        description: '',
        // Diigo writes no_tag on every bookmark that has none.
        tags: (a.get('TAGS') ?? '').split(',').filter((t) => t.trim() !== '' && t.trim() !== 'no_tag'),
        collections: path.length ? [path.join(' / ')] : [],
        private: isPrivate === '1' ? true : isPrivate === '0' ? false : null,
        savedAt: readDate(a.get('ADD_DATE')),
        annotations: [],
      };
      entries.push(last);
    } else if (folder !== undefined) {
      // Folders on the bookmarks bar are named without the bar.
      const isBar = /PERSONAL_TOOLBAR_FOLDER="true"/i.test(folderAttrs ?? '');
      heading = isBar ? null : decodeEntities(folder).trim() || null;
      last = null;
    } else if (description !== undefined) {
      if (last) last.description = decodeEntities(description).trim();
    } else if (/^<DL>$/i.test(token)) {
      folders.push(heading);
      heading = null;
    } else {
      folders.pop();
      last = null;
    }
  }
  return entries;
}
