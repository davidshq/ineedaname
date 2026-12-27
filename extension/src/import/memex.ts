/**
 * Reads library.json, the file extracted from Memex 1's local databases, and the file that tools/diigo-convert.ts
 * writes, which has the same layout with a named source and a few more fields.
 */
import { UserError } from '../errors';
import { cleanTags } from '../store/names';
import { webAddress } from '../url/address';
import { fragmentToText, htmlToText, looksLikeHtml } from './text';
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

export function isConvertedFile(value: unknown): boolean {
  return isRow(value) && value.format === 'ineedaname-import';
}

/** Fields that are read, or that only say where the extraction found a record. Any other is reported. */
const PAGE_FIELDS = new Set([
  'url', 'title', 'description', 'tags', 'spaces', 'spacesAdded', 'saved', 'bookmarked', 'annotations',
  'authors', 'publication', 'published', 'accessed', 'preview', 'id', 'sources',
]);
const HIGHLIGHT_FIELDS = new Set(['id', 'quote', 'note', 'color', 'created', 'edited', 'selector', 'spaces', 'page', 'pageTitle', 'sources']);
const CONVERTED_PAGE_FIELDS = new Set([...PAGE_FIELDS, 'private', 'inbox']);
const CONVERTED_HIGHLIGHT_FIELDS = new Set([...HIGHLIGHT_FIELDS, 'original']);
const NAMES: Record<string, string> = { text: 'saved page text', entities: 'authors' };

const isBlank = (v: unknown) =>
  v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && Object.keys(v).length === 0);

/** How the two kinds of file differ. */
interface Kind {
  /** What messages call the file. */
  name: string;
  /** Before the ids of its highlights, so that two sources never share one. */
  idPrefix: string;
  source: string;
  converted: boolean;
  readable: (raw: string) => string;
}

/** Reads library.json: version 1, or version 2, which adds nesting, publication details and the dates in spacesAdded. */
export function readMemex(value: unknown): ImportFile {
  const kind = { name: 'Memex file', idPrefix: 'memex', source: 'memex-1', converted: false, readable: memexText };
  if (!isRow(value) || (value.version !== 1 && value.version !== 2)) throw badLayout(kind);
  return readLibraryFile(value, kind);
}

/** Reads a converted file. Its highlights hold HTML, and their ids begin with the source that it names. */
export function readConverted(value: unknown): ImportFile {
  const name = 'converted file';
  if (!isRow(value) || value.version !== 1 || typeof value.source !== 'string' || !/^[a-z0-9]+$/.test(value.source) || value.source === 'memex') {
    throw badLayout({ name });
  }
  return readLibraryFile(value, { name, idPrefix: value.source, source: value.source, converted: true, readable: fragmentToText });
}

const badLayout = ({ name }: Pick<Kind, 'name'>, part?: string) =>
  new BadImportFileError(`${part ? `${part} in this` : 'This'} ${name} isn't in the expected layout.`);

function readLibraryFile(value: Row, kind: Kind): ImportFile {
  if (!Array.isArray(value.pages)) throw badLayout(kind);
  const listed: unknown[] = Array.isArray(value.collections) ? value.collections : [];
  const collections = listed.map((c, i) => {
    if (!isRow(c) || typeof c.name !== 'string' || (c.parent !== null && typeof c.parent !== 'string')) {
      throw badLayout(kind, `Collection ${i + 1}`);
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
      throw badLayout(kind, `Page ${i + 1}`);
    }
    const preview = text(page.preview).trim();
    const previewUrl = webAddress(preview) ?? '';
    if (preview && !previewUrl) leaveOut('page', 'preview image links that are not web addresses');
    reportOthers(page, kind.converted ? CONVERTED_PAGE_FIELDS : PAGE_FIELDS, 'page');
    const added = isRow(page.spacesAdded) ? Object.entries(page.spacesAdded) : [];
    return {
      url: page.url.trim(),
      title: text(page.title),
      description: text(page.description),
      tags: texts(page.tags),
      collections: texts(page.spaces),
      private: kind.converted && typeof page.private === 'boolean' ? page.private : null,
      inbox: kind.converted && page.inbox === true,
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
      annotations: page.annotations.flatMap((a: unknown, n) => {
        if (!isRow(a) || typeof a.id !== 'string' || a.id === '') throw badLayout(kind, `Highlight ${n + 1} on page ${i + 1}`);
        reportOthers(a, kind.converted ? CONVERTED_HIGHLIGHT_FIELDS : HIGHLIGHT_FIELDS, 'highlight');
        const read = annotation(a, a.id, kind);
        if (!kind.converted || read.quote || read.note) return [read];
        leaveOut('highlight', 'highlights without any text');
        return [];
      }),
    };
  });
  return { entries, collections, leftOut: [...leftOut.values()] };
}

function annotation(a: Row, id: string, kind: Kind): ImportAnnotation {
  const raw = { quote: text(a.quote), note: text(a.note) };
  const quote = kind.readable(raw.quote);
  const note = kind.readable(raw.note);
  const place = kind.converted && isRow(a.original) ? a.original.place : undefined;
  const original = {
    ...(quote === raw.quote.trim() ? {} : { quote: raw.quote }),
    ...(note === raw.note.trim() ? {} : { note: raw.note }),
    ...(typeof place === 'number' && Number.isFinite(place) ? { place } : {}),
  };
  return {
    id: `${kind.idPrefix}:${id}`,
    quote,
    note,
    color: typeof a.color === 'string' ? a.color : null,
    createdAt: time(a.created),
    updatedAt: time(a.edited),
    selector: a.selector ?? null,
    source: kind.source,
    original: Object.keys(original).length ? original : null,
    collections: texts(a.spaces),
  };
}

/** Memex stores most highlights as HTML. Keep the markup, but show and search plain text. */
const memexText = (raw: string): string => (looksLikeHtml(raw) ? htmlToText(raw) : raw.trim());
