/**
 * Converts the bookmarks that diigo-download saved into one import file, imports/diigo-import.json:
 *   npm run diigo-convert
 * The API leaves out files stored on Diigo, so their highlights come from Diigo's CSV export in imports/.
 * Prints counts only, and errors name a place and never quote the data, as all of it is private.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeUrl } from '../src/url/normalize.ts';

const STORED_FILE = 'https://www.diigo.com/item/';

interface Highlight {
  id: string;
  /** As Diigo gave it, with any markup. */
  quote: string;
  note: string;
  created: string | null;
  /** When its latest comment was written. */
  edited: string | null;
  original: { place: number };
}
interface Page {
  url: string;
  title: string;
  description: string;
  tags: string[];
  saved: string;
  /** Left out when the source does not say. */
  private?: boolean;
  /** True for a page marked as read later. */
  inbox?: true;
  annotations: Highlight[];
}
interface Comment {
  text: string;
  date: string | null;
}
interface Found {
  quote: string;
  comments: Comment[];
  created: string | null;
}
type Bookmark = Omit<Page, 'annotations'> & { found: Found[] };

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

function text(row: Row, field: string, where: string): string {
  const value = row[field];
  if (typeof value !== 'string') throw new Error(`${where}: ${field} is not text.`);
  return value;
}

function yes(row: Row, field: string, where: string): boolean {
  const value = row[field];
  if (value !== 'yes' && value !== 'no') throw new Error(`${where}: ${field} is neither yes nor no.`);
  return value === 'yes';
}

function rows(value: unknown, where: string): Row[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new Error(`${where} is not a list of records.`);
  return value;
}

/** Both sources give UTC: "2024/03/21 10:20:30 +0000" in the API, "2024-03-21 10:20:30" in the CSV. */
function date(raw: string, where: string): string {
  const [, y, m, d, time] = /^(\d{4})[/-](\d\d)[/-](\d\d) (\d\d:\d\d:\d\d)(?: \+0000)?$/.exec(raw) ?? [];
  const ms = Date.parse(`${y}-${m}-${d}T${time}Z`);
  if (Number.isNaN(ms)) throw new Error(`${where}: the date is not in the expected form.`);
  return new Date(ms).toISOString();
}

/** Diigo writes no_tag on a bookmark that has none. */
const tags = (raw: string) => raw.split(',').map((t) => t.trim()).filter((t) => t && t !== 'no_tag');

/** Reads one saved answer of the API. */
export function readApi(json: string, file: string): Bookmark[] {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (cause) {
    throw new Error(`${file} is not complete JSON.`, { cause });
  }
  return rows(value, file).map((b, i) => {
    const where = `${file}, bookmark ${i + 1}`;
    return {
      url: text(b, 'url', where),
      title: text(b, 'title', where),
      description: text(b, 'desc', where),
      tags: tags(text(b, 'tags', where)),
      saved: date(text(b, 'created_at', where), where),
      private: !yes(b, 'shared', where),
      ...(yes(b, 'readlater', where) ? { inbox: true as const } : {}),
      found: rows(b.annotations, `${where}: annotations`).map((a, n) => {
        const at = `${where}, highlight ${n + 1}`;
        return {
          quote: text(a, 'content', at),
          comments: rows(a.comments, `${at}: comments`).map((c) => ({ text: text(c, 'content', at), date: date(text(c, 'created_at', at), at) })),
          created: date(text(a, 'created_at', at), at),
        };
      }),
    };
  });
}

/** The records of a CSV file. Quoted values can hold commas, line ends and doubled quotes. */
function parseCsv(csv: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  const value = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/y;
  while (value.lastIndex < csv.length) {
    const m = value.exec(csv);
    if (!m) throw new Error(`The CSV cannot be read after record ${records.length}.`);
    record.push(m[1]?.replaceAll('""', '"') ?? m[2] ?? '');
    if (m[3] === ',' && value.lastIndex < csv.length) continue;
    if (m[3] === ',') record.push('');
    records.push(record);
    record = [];
  }
  return records;
}

/** Reads the files stored on Diigo from its CSV export, and leaves out every other bookmark. */
export function readCsv(csv: string): Bookmark[] {
  const [header = [], ...records] = parseCsv(csv);
  return records.flatMap((values, i) => {
    const where = `CSV record ${i + 1}`;
    if (values.length !== header.length) throw new Error(`${where} has ${values.length} values instead of ${header.length}.`);
    const row = Object.fromEntries(header.map((name, n) => [name, values[n]]));
    const url = text(row, 'url', where);
    if (!url.startsWith(STORED_FILE)) return [];
    return [{
      url,
      title: text(row, 'title', where),
      description: text(row, 'description', where),
      tags: tags(text(row, 'tags', where)),
      saved: date(text(row, 'created_at', where), where),
      found: readCsvHighlights(text(row, 'annotations', where), where),
    }];
  });
}

/** A highlight or note starts at a line with its label, and runs to the next one. A note belongs to the highlight before it. */
function readCsvHighlights(raw: string, where: string): Found[] {
  const found: Found[] = [];
  for (const part of raw.split(/(?<=^|\n)(?=Highlight:|Sticky notes:)/)) {
    const [, label, content = ''] = /^(Highlight|Sticky notes):(.*)$/s.exec(part) ?? [];
    const last = found.at(-1);
    if (label === 'Highlight') found.push({ quote: content.trim(), comments: [], created: null });
    else if (label && last) last.comments.push({ text: content, date: null });
    else if (part.trim()) throw new Error(`${where}: text that belongs to no highlight.`);
  }
  return found;
}

const oneSpaced = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The same highlight gets the same id in every download, so that a newer file adds only what is new.
 * Never change how it is made: every highlight would be imported again. One without text goes by its
 * comments, after an empty line, which no other can have.
 */
export function highlightId(pageKey: string, quote: string, comments: string[]): string {
  const content = oneSpaced(quote) || `\n${oneSpaced(comments.join(' '))}`;
  return createHash('sha256').update(`${pageKey}\n${content}`).digest('hex');
}

/** Puts both sources into the layout of library.json. Pages with neither highlights nor a read later mark are left to the bookmark file. */
export function convert(api: Bookmark[], csv: Bookmark[]) {
  const keyOf = (b: { url: string }) => normalizeUrl(b.url) ?? b.url;
  const inApi = new Set(api.map(keyOf));
  const stored = csv.filter((b) => !inApi.has(keyOf(b)));
  const counts = { bookmarks: api.length, storedFiles: stored.length, highlights: 0, repeats: 0, empty: 0, written: 0, notes: 0, edited: 0, undated: 0, pages: 0, inbox: 0 };
  const known = new Map<string, { highlight: Highlight; comments: Set<string> }>();
  const places = new Map<string, number>();
  const pages: Page[] = [];
  for (const { found, ...page } of [...api, ...stored]) {
    const key = keyOf(page);
    const annotations: Highlight[] = [];
    for (const { quote, comments: all, created } of found) {
      counts.highlights++;
      const comments = all.map((c) => ({ ...c, text: c.text.trim() })).filter((c) => c.text);
      if (!quote.trim() && !comments.length) {
        counts.empty++;
        continue;
      }
      const id = highlightId(key, quote, comments.map((c) => c.text));
      // ISO dates sort as text.
      const edited = comments.flatMap((c) => c.date ?? []).sort().at(-1) ?? null;
      const before = known.get(id);
      if (before) {
        counts.repeats++;
        for (const c of comments) before.comments.add(c.text);
        const { highlight } = before;
        if (edited && (!highlight.edited || edited > highlight.edited)) highlight.edited = edited;
        if (created && (!highlight.created || created < highlight.created)) highlight.created = created;
        continue;
      }
      const place = (places.get(key) ?? 0) + 1;
      places.set(key, place);
      const highlight = { id, quote, note: '', created, edited, original: { place } };
      known.set(id, { highlight, comments: new Set(comments.map((c) => c.text)) });
      annotations.push(highlight);
    }
    if (page.inbox) counts.inbox++;
    if (annotations.length || page.inbox) pages.push({ ...page, annotations });
  }
  for (const { highlight, comments } of known.values()) {
    highlight.note = [...comments].join('\n\n');
    counts.written++;
    if (highlight.note) counts.notes++;
    if (highlight.edited) counts.edited++;
    if (!highlight.created) counts.undated++;
  }
  counts.pages = pages.length;
  return { file: { format: 'ineedaname-import', version: 1, source: 'diigo', collections: [], pages }, counts };
}

/** Converts what is in the imports folder, and gives the counts. */
export function convertFolder(imports: string) {
  const answers = path.join(imports, 'diigo-api/bookmarks');
  const api = fs.readdirSync(answers).filter((f) => f.endsWith('.json')).sort()
    .flatMap((f) => readApi(fs.readFileSync(path.join(answers, f), 'utf8'), f));
  const [csv, ...others] = fs.readdirSync(imports).filter((f) => /_csv_.*\.csv$/.test(f));
  if (!csv || others.length) throw new Error('Put exactly one CSV export from Diigo (..._csv_....csv) in imports/.');
  const { file, counts } = convert(api, readCsv(fs.readFileSync(path.join(imports, csv), 'utf8')));
  // Renamed when whole, so that a file that is there is always complete.
  const out = path.join(imports, 'diigo-import.json');
  fs.writeFileSync(`${out}.part`, JSON.stringify(file), { mode: 0o600 });
  fs.renameSync(`${out}.part`, out);
  return counts;
}

if (import.meta.main) {
  try {
    console.log(convertFolder(path.resolve(import.meta.dirname, '../../imports')));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Something went wrong.');
    process.exitCode = 1;
  }
}
