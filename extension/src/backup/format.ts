/**
 * The backup file: gzipped text with one JSON value per line.
 *
 *   {"format":"ineedaname-library","version":2,"keyVersion":2,"createdAt":"...","counts":{...}}
 *   {"settings":{...}}
 *   {"page":{...}}          one per page, deletion records included
 *   {"annotation":{...}}
 *   {"collection":{...}}
 *   {"end":true,"sha256":"..."}   checksum of every byte before this line
 *
 * Version 1 had no nested collections, publication details, or collections on
 * highlights. Such files are brought up to date as they are read.
 *
 * A file without a correct last line is damaged. Raise VERSION when an older
 * extension could not read a new file correctly.
 */
import { UserError } from '../errors';
import { batches } from '../store/library';
import { DEFAULT_SETTINGS, type Snapshot } from '../store/types';
import { upgradeAnnotation, upgradeCollection, upgradePage } from '../store/upgrade';
import { KEY_VERSION } from '../url/normalize';
import { hasSomeStamps, isAnnotation, isCollection, isPage, isSettings } from './check';

export const FORMAT = 'ineedaname-library';
export const VERSION = 2;

export interface BackupCounts {
  pages: number;
  annotations: number;
  collections: number;
}

export interface OpenedBackup {
  createdAt: number;
  /** Without deletion records. */
  counts: BackupCounts;
  data: Snapshot;
}

export class BackupFileError extends UserError {
  constructor(
    readonly reason: 'not-a-backup' | 'damaged' | 'newer',
    message: string,
  ) {
    super(message);
  }
}

const damaged = () => new BackupFileError('damaged', 'This backup is damaged or incomplete. Try another one.');
const notABackup = () => new BackupFileError('not-a-backup', "This isn't a backup file from this extension.");

export function liveCounts(data: Omit<Snapshot, 'settings'>): BackupCounts {
  const live = (rows: { deleted: unknown }[]) => rows.reduce((n, r) => n + (r.deleted === null ? 1 : 0), 0);
  return { pages: live(data.pages), annotations: live(data.annotations), collections: live(data.collections) };
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** How much is compressed at a time. */
const SLICE = 1024 * 1024;

/**
 * Makes a backup file from records that are added in batches, so that they need not all be in memory at once.
 * The text of the file does have to be: the browser can only make a checksum of data in one piece, and copies it
 * to do so. The peak is therefore about twice the size of that text.
 */
export class BackupWriter {
  private readonly encoder = new TextEncoder();
  private readonly parts: Uint8Array<ArrayBuffer>[] = [];
  private readonly counts: BackupCounts = { pages: 0, annotations: 0, collections: 0 };

  add({ settings, pages = [], annotations = [], collections = [] }: Partial<Snapshot>): void {
    const live = liveCounts({ pages, annotations, collections });
    this.counts.pages += live.pages;
    this.counts.annotations += live.annotations;
    this.counts.collections += live.collections;
    if (settings) this.parts.push(this.lines([{ settings }]));
    if (pages.length) this.parts.push(this.lines(pages.map((page) => ({ page }))));
    if (annotations.length) this.parts.push(this.lines(annotations.map((annotation) => ({ annotation }))));
    if (collections.length) this.parts.push(this.lines(collections.map((collection) => ({ collection }))));
  }

  /** The finished file. Nothing can be added after this. */
  async finish(createdAt: number): Promise<Blob> {
    // Made last, as only now the counts are known.
    this.parts.unshift(this.lines([
      { format: FORMAT, version: VERSION, keyVersion: KEY_VERSION, createdAt: new Date(createdAt).toISOString(), counts: this.counts },
    ]));
    const body = this.takeBody();
    const end = this.lines([{ end: true, sha256: await sha256(body) }]);

    const zip = new CompressionStream('gzip');
    const file = new Response(zip.readable, { headers: { 'content-type': 'application/gzip' } }).blob();
    const writer = zip.writable.getWriter();
    const write = async () => {
      // In slices, as a stream made from a Blob would first copy the whole body into one.
      for (let at = 0; at < body.length; at += SLICE) await writer.write(body.subarray(at, at + SLICE));
      await writer.write(end);
      await writer.close();
    };
    return (await Promise.all([file, write()]))[0];
  }

  private lines(rows: unknown[]): Uint8Array<ArrayBuffer> {
    // A copy, as Chrome itself also holds on to what encode returns, and takeBody could then not free it.
    return this.encoder.encode(rows.map((r) => JSON.stringify(r) + '\n').join('')).slice();
  }

  /** Joins the parts, freeing each one as it is copied. */
  private takeBody(): Uint8Array<ArrayBuffer> {
    const body = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = body.length;
    for (let part = this.parts.pop(); part; part = this.parts.pop()) {
      at -= part.length;
      body.set(part, at);
      // Frees it now. Otherwise most parts are still there when the checksum makes its copy, a third one.
      part.buffer.transfer(0);
    }
    return body;
  }
}

/** The same for a library that is already in memory. */
export function writeBackup({ settings, pages, annotations, collections }: Snapshot, createdAt: number): Promise<Blob> {
  const writer = new BackupWriter();
  writer.add({ settings });
  for (const batch of batches(pages)) writer.add({ pages: batch });
  for (const batch of batches(annotations)) writer.add({ annotations: batch });
  for (const batch of batches(collections)) writer.add({ collections: batch });
  return writer.finish(createdAt);
}

/** Reads and fully checks a backup. Throws BackupFileError if it cannot be trusted. */
export async function openBackup(file: Blob): Promise<OpenedBackup> {
  const bytes = await unzip(file);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const NEWLINE = 10;

  const headerEnd = bytes.indexOf(NEWLINE);
  const header = parse(decoder.decode(bytes.subarray(0, headerEnd < 0 ? Math.min(bytes.length, 4096) : headerEnd)));
  if (header?.format !== FORMAT || typeof header.version !== 'number') throw notABackup();
  if (header.version > VERSION) {
    throw new BackupFileError('newer', 'This backup was made by a newer version. Update the extension, then try again.');
  }

  if (bytes.at(-1) !== NEWLINE) throw damaged();
  const lastStart = bytes.lastIndexOf(NEWLINE, bytes.length - 2) + 1;
  const last = parse(decoder.decode(bytes.subarray(lastStart)));
  if (last?.end !== true || last.sha256 !== (await sha256(bytes.slice(0, lastStart)))) throw damaged();

  const data: Snapshot = { pages: [], annotations: [], collections: [], settings: DEFAULT_SETTINGS };
  for (let at = headerEnd + 1; at < lastStart; ) {
    const next = bytes.indexOf(NEWLINE, at);
    const row = parse(decoder.decode(bytes.subarray(at, next)));
    at = next + 1;
    if (header.version === 1 && row) upgradeRow(row);
    if (isPage(row?.page)) data.pages.push(row.page);
    else if (isAnnotation(row?.annotation)) data.annotations.push(row.annotation);
    else if (isCollection(row?.collection)) data.collections.push(row.collection);
    else if (isSettings(row?.settings)) data.settings = { ...DEFAULT_SETTINGS, ...row.settings };
    else throw damaged();
  }
  const createdAt = Date.parse(String(header.createdAt));
  if (Number.isNaN(createdAt)) throw damaged();
  return { createdAt, counts: liveCounts(data), data };
}

function upgradeRow({ page, annotation, collection }: Record<string, unknown>): void {
  if (hasSomeStamps(page)) upgradePage(page);
  if (hasSomeStamps(annotation)) upgradeAnnotation(annotation);
  if (hasSomeStamps(collection)) upgradeCollection(collection);
}

async function unzip(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  // Some cloud tools unzip on download, so accept the plain text too.
  if (start[0] !== 0x1f || start[1] !== 0x8b) return new Uint8Array(await file.arrayBuffer());
  try {
    const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw damaged();
  }
}

function parse(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
