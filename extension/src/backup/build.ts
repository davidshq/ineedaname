import { UserError } from '../errors';
import { LibraryChangedError, type Library } from '../store/library';
import { BackupWriter } from './format';

/** What the build worker sends back, once. */
export type BuildReply = { file: Blob; change: number } | { error: string };

const TRIES = 2;

/** Reads the library in batches and makes a backup of it as of one moment, with the change counter of that moment. */
export async function buildBackup(library: Library, createdAt: number): Promise<{ file: Blob; change: number }> {
  for (let tries = 1; ; tries++) {
    const writer = new BackupWriter();
    try {
      const change = await library.readInBatches((rows) => writer.add(rows));
      return { file: await writer.finish(createdAt), change };
    } catch (error) {
      if (!(error instanceof LibraryChangedError)) throw error;
      if (tries === TRIES) throw new UserError('Your library kept changing while it was being backed up.', { cause: error });
    }
  }
}
