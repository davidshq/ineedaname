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

export async function writeBackup(data: Snapshot, createdAt: number): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const add = (rows: unknown[]) => parts.push(encoder.encode(rows.map((r) => JSON.stringify(r) + '\n').join('')));

  const counts = liveCounts(data);
  add([{ format: FORMAT, version: VERSION, keyVersion: KEY_VERSION, createdAt: new Date(createdAt).toISOString(), counts }]);
  add([{ settings: data.settings }]);
  for (const batch of batches(data.pages)) add(batch.map((page) => ({ page })));
  for (const batch of batches(data.annotations)) add(batch.map((annotation) => ({ annotation })));
  for (const batch of batches(data.collections)) add(batch.map((collection) => ({ collection })));

  const body = new Uint8Array(await new Blob(parts).arrayBuffer());
  const end = encoder.encode(JSON.stringify({ end: true, sha256: await sha256(body) }) + '\n');
  const zipped = new Blob([body, end]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(zipped, { headers: { 'content-type': 'application/gzip' } }).blob();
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
    else if (isSettings(row?.settings)) data.settings = row.settings;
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
