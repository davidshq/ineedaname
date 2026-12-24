/** Reads library.json, the file extracted from Memex 1's local databases. */
import { UserError } from '../errors';
import { cleanTags } from '../store/names';
import { webAddress } from '../url/address';
import { htmlToText, looksLikeHtml } from './text';
import type { ImportAnnotation, ImportFile, LeftOut } from './plan';

export class BadImportFileError extends UserError {}

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function time(v: unknown): number | null {
  const ms = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

const earliest = (...times: (number | null)[]): number | null => {
  const known = times.filter((t) => t !== null);
  return known.length ? Math.min(...known) : null;
};

export function isMemexFile(value: unknown): boolean {
  return isRow(value) && value.format === 'memex-v1-export';
}

/** Fields that are read, or that only say where the extraction found a record. Any other is reported. */
const PAGE_FIELDS = new Set([
  'url', 'title', 'description', 'tags', 'spaces', 'spacesAdded', 'saved', 'bookmarked', 'annotations',
  'authors', 'publication', 'published', 'accessed', 'preview', 'id', 'sources',
]);
const HIGHLIGHT_FIELDS = new Set(['id', 'quote', 'note', 'color', 'created', 'edited', 'selector', 'spaces', 'page', 'pageTitle', 'sources']);
const NAMES: Record<string, string> = { text: 'saved page text', entities: 'authors' };

const isBlank = (v: unknown) =>
  v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && Object.keys(v).length === 0);

/** Reads library.json: version 1, or version 2, which adds nesting, publication details and the dates in spacesAdded. */
export function readMemex(value: unknown): ImportFile {
  if (!isRow(value) || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.pages)) {
    throw new BadImportFileError("This Memex file isn't in the expected layout.");
  }
  const listed: unknown[] = Array.isArray(value.collections) ? value.collections : [];
  const collections = listed.map((c, i) => {
    if (!isRow(c) || typeof c.name !== 'string' || (c.parent !== null && typeof c.parent !== 'string')) {
      throw new BadImportFileError(`Collection ${i + 1} in this Memex file isn't in the expected layout.`);
    }
    return { name: c.name, parent: c.parent };
  });

  const leftOut = new Map<string, LeftOut>();
  const leaveOut = (from: LeftOut['from'], what: string) => {
    const seen = leftOut.get(`${from} ${what}`);
    if (seen) seen.count++;
    else leftOut.set(`${from} ${what}`, { what, count: 1, from });
  };
  const reportOthers = (row: Row, known: Set<string>, from: LeftOut['from']) => {
    for (const [field, v] of Object.entries(row)) if (!known.has(field) && !isBlank(v)) leaveOut(from, NAMES[field] ?? field);
  };

  const entries = value.pages.map((page: unknown, i) => {
    if (!isRow(page) || typeof page.url !== 'string' || !Array.isArray(page.annotations)) {
      throw new BadImportFileError(`Page ${i + 1} in this Memex file isn't in the expected layout.`);
    }
    const preview = text(page.preview).trim();
    const previewUrl = webAddress(preview) ?? '';
    if (preview && !previewUrl) leaveOut('page', 'preview image links that are not web addresses');
    reportOthers(page, PAGE_FIELDS, 'page');
    const added = isRow(page.spacesAdded) ? Object.entries(page.spacesAdded) : [];
    return {
      url: page.url.trim(),
      title: text(page.title),
      description: text(page.description),
      tags: texts(page.tags),
      collections: texts(page.spaces),
      private: null,
      savedAt: earliest(time(page.saved), time(page.bookmarked)),
      collectionDates: Object.fromEntries(added.flatMap(([name, at]) => {
        const ms = time(at);
        return ms === null ? [] : [[name, ms]];
      })),
      details: {
        authors: cleanTags(texts(page.authors)),
        publication: text(page.publication).trim(),
        publishedAt: time(page.published),
        accessedAt: time(page.accessed),
        previewUrl,
      },
      annotations: page.annotations.map((a: unknown, n) => {
        if (isRow(a)) reportOthers(a, HIGHLIGHT_FIELDS, 'highlight');
        return annotation(a, i, n);
      }),
    };
  });
  return { entries, collections, leftOut: [...leftOut.values()] };
}

function annotation(a: unknown, page: number, n: number): ImportAnnotation {
  if (!isRow(a) || typeof a.id !== 'string' || a.id === '') {
    throw new BadImportFileError(`Highlight ${n + 1} on page ${page + 1} in this Memex file isn't in the expected layout.`);
  }
  const quote = readable(text(a.quote));
  const note = readable(text(a.note));
  const original = {
    ...(quote.original === undefined ? {} : { quote: quote.original }),
    ...(note.original === undefined ? {} : { note: note.original }),
  };
  return {
    id: `memex:${a.id}`,
    quote: quote.text,
    note: note.text,
    color: typeof a.color === 'string' ? a.color : null,
    createdAt: time(a.created),
    updatedAt: time(a.edited),
    selector: a.selector ?? null,
    source: 'memex-1',
    original: Object.keys(original).length ? original : null,
    collections: texts(a.spaces),
  };
}

/** Memex stores most highlights as HTML. Keep the markup, but show and search plain text. */
function readable(raw: string): { text: string; original?: string } {
  if (!looksLikeHtml(raw)) return { text: raw.trim() };
  return { text: htmlToText(raw), original: raw };
}
