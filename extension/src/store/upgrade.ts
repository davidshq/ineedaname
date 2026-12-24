/**
 * Brings records written before version 2 (of the database and of backup files)
 * up to date by adding the fields that version 2 introduced, empty.
 */
import type { Stamp } from './hlc';
import type { AnnotationFields, CollectionRecord, PageFields } from './types';

type NewPageFields = Pick<PageFields, 'collectionDates' | 'authors' | 'publication' | 'publishedAt' | 'accessedAt' | 'previewUrl'>;

export const blankPageDetails = (): NewPageFields => ({
  collectionDates: {}, authors: [], publication: '', publishedAt: null, accessedAt: null, previewUrl: '',
});
const blankAnnotationDetails = (): Pick<AnnotationFields, 'collections'> => ({ collections: [] });
const blankCollectionDetails = (): Pick<CollectionRecord, 'parent'> => ({ parent: null });

interface OldRecord {
  stamps: Record<string, Stamp>;
}

/** Adds the fields in place. They get the record's oldest stamp, so any real value counts as newer. */
function add(record: OldRecord, blanks: object): void {
  const [oldest] = Object.values(record.stamps).sort();
  if (oldest === undefined) throw new Error('Cannot upgrade a record that has no stamps.');
  for (const [field, value] of Object.entries(blanks)) {
    Object.assign(record, { [field]: value });
    record.stamps[field] = oldest;
  }
}

export const upgradePage = (record: OldRecord) => add(record, blankPageDetails());
export const upgradeAnnotation = (record: OldRecord) => add(record, blankAnnotationDetails());
export const upgradeCollection = (record: OldRecord) => add(record, blankCollectionDetails());
