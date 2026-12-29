/** Shape checks for records read from a file, which is outside data whatever its checksum says. */
import { isStamp } from '../store/hlc';
import type { AnnotationFields, AnnotationRecord, CollectionRecord, PageFields, PageRecord, Settings } from '../store/types';

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const isTime = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));
const isDeletion = (v: unknown) => v === null || isStamp(v);
const hasStamps = (v: unknown, fields: string[]) => isRow(v) && fields.every((f) => isStamp(v[f]));

// Objects, so that the type check fails when a field is missing here. A new one also needs a check of its value below.
const PAGE = Object.keys({
  url: true, title: true, description: true, tags: true, collections: true, private: true, inbox: true, savedAt: true,
  collectionDates: true, authors: true, publication: true, publishedAt: true, accessedAt: true, previewUrl: true,
} satisfies Record<keyof PageFields, true>);
const ANNOTATION = Object.keys({
  pageKey: true, quote: true, note: true, color: true, createdAt: true, updatedAt: true, selector: true, source: true, original: true, collections: true,
} satisfies Record<keyof AnnotationFields, true>);

/** Enough of a record's shape to add the fields that newer versions have. The full check comes after. */
export function hasSomeStamps(v: unknown): v is { stamps: Record<string, string> } {
  return isRow(v) && isRow(v.stamps) && Object.keys(v.stamps).length > 0 && Object.values(v.stamps).every(isStamp);
}

export function isPage(v: unknown): v is PageRecord {
  return (
    isRow(v) &&
    isText(v.key) &&
    v.key !== '' &&
    isText(v.url) &&
    isText(v.title) &&
    isText(v.description) &&
    isTexts(v.tags) &&
    isTexts(v.collections) &&
    typeof v.private === 'boolean' &&
    (v.inbox === 0 || v.inbox === 1) &&
    isTime(v.savedAt) &&
    isRow(v.collectionDates) &&
    Object.values(v.collectionDates).every((d) => typeof d === 'number' && Number.isFinite(d)) &&
    isTexts(v.authors) &&
    isText(v.publication) &&
    isTime(v.publishedAt) &&
    isTime(v.accessedAt) &&
    isText(v.previewUrl) &&
    isDeletion(v.deleted) &&
    hasStamps(v.stamps, PAGE)
  );
}

export function isAnnotation(v: unknown): v is AnnotationRecord {
  return (
    isRow(v) &&
    isText(v.id) &&
    v.id !== '' &&
    isText(v.pageKey) &&
    isText(v.quote) &&
    isText(v.note) &&
    (v.color === null || isText(v.color)) &&
    isTime(v.createdAt) &&
    isTime(v.updatedAt) &&
    'selector' in v &&
    isText(v.source) &&
    (v.original === null || isRow(v.original)) &&
    isTexts(v.collections) &&
    isDeletion(v.deleted) &&
    hasStamps(v.stamps, ANNOTATION)
  );
}

export function isCollection(v: unknown): v is CollectionRecord {
  return (
    isRow(v) &&
    isText(v.id) &&
    v.id !== '' &&
    isText(v.name) &&
    (v.parent === null || isText(v.parent)) &&
    isDeletion(v.deleted) &&
    hasStamps(v.stamps, ['name', 'parent'])
  );
}

/** Backups made before sites could be turned off have no list of them. */
export function isSettings(v: unknown): v is Omit<Settings, 'blockedSites'> & Partial<Settings> {
  return isRow(v) && typeof v.privateByDefault === 'boolean' && typeof v.autoBackup === 'boolean' && (v.blockedSites === undefined || isTexts(v.blockedSites));
}
