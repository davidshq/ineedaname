import { isBookmarksFile, readBookmarks } from './bookmarks';
import { BadImportFileError, isMemexFile, readMemex } from './memex';
import type { ImportFile } from './plan';

const ACCEPTED =
  "That file can't be imported. Choose a bookmark file (.html) from Diigo or a browser, or library.json from Memex 1. Unzip it first if it is a .zip.";

export async function readImportFile(file: Blob): Promise<ImportFile> {
  const text = await file.text();
  if (isBookmarksFile(text)) return { entries: readBookmarks(text), collections: [], leftOut: [] };
  let value: unknown = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Not JSON either, so it is reported below like any other unsupported file.
  }
  if (isMemexFile(value)) return readMemex(value);
  throw new BadImportFileError(ACCEPTED);
}

export { BadImportFileError };
