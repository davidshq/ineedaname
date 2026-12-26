import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeLibrary } from '../../tests/support/generate';
import { Library } from '../store/library';
import { buildBackup } from './build';
import { openBackup } from './format';

const AT = Date.UTC(2026, 0, 2, 3, 4, 5);
let n = 0;
let library: Library;

beforeEach(async () => {
  library = new Library(`build-${n++}`);
  await library.replaceAll(makeLibrary(20, 40), 0);
});

/** Saves a page after the pages were read and before the highlights are, in each of the first `times` tries. */
function saveDuringBackup(times: number) {
  const read = library.readInBatches.bind(library);
  let saves = 0;
  return vi.spyOn(library, 'readInBatches').mockImplementation((take) => {
    let saved = saves >= times;
    return read((rows) => {
      take(rows);
      if (!rows.pages || saved) return;
      saved = true;
      // Asked for before the next batch is, so the database does it first.
      void library.savePage({ url: `https://example.com/${saves++}`, title: '', description: '', tags: [], collections: [], private: true });
    });
  });
}

describe('building a backup', () => {
  it('holds the whole library and the change counter it was read at', async () => {
    const { change, ...data } = await library.snapshot();
    const built = await buildBackup(library, AT);
    expect(built.change).toBe(change);
    expect(await openBackup(built.file)).toEqual({ createdAt: AT, counts: { pages: 20, annotations: 40, collections: 9 }, data });
  });

  it('starts again when a page is saved meanwhile, and then holds that page', async () => {
    const reads = saveDuringBackup(1);
    const built = await buildBackup(library, AT);
    expect(reads).toHaveBeenCalledTimes(2);
    const { change, ...data } = await library.snapshot();
    expect(built.change).toBe(change);
    const opened = await openBackup(built.file);
    expect(opened.counts.pages).toBe(21);
    expect(opened.data).toEqual(data);
  });

  it('fails with a message when the library changes the second time too', async () => {
    const reads = saveDuringBackup(2);
    await expect(buildBackup(library, AT)).rejects.toThrow('Your library kept changing while it was being backed up.');
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
