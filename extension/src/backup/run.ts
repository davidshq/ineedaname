import { UserError, explain } from '../errors';
import type { Library } from '../store/library';
import { KEEP_AUTOMATIC, isBackupDue } from './schedule';

export const BACKUP_FOLDER = 'ineedaname-backups';

export type BackupKind = 'automatic' | 'manual' | 'before-restore';
export type BackupResult = { ok: true; path: string } | { ok: false; error: string };

export interface BuiltBackup {
  /** Object URL of the finished file. */
  url: string;
  size: number;
  /** The change counter the file's contents were read at. */
  change: number;
}

/** The file is whole, but not where it should be. It is left there, as the user may have chosen the place. */
class MisplacedBackupError extends UserError {}

interface DownloadState {
  id: number;
  filename: string;
  state: string;
  error?: string;
  fileSize: number;
  exists: boolean;
}

/** The parts of chrome.downloads used here. */
export interface DownloadsApi {
  download(o: { url: string; filename: string; saveAs: boolean; conflictAction: 'uniquify' }): Promise<number>;
  search(o: { id: number }): Promise<DownloadState[]>;
  cancel(id: number): Promise<void>;
  removeFile(id: number): Promise<void>;
  erase(o: { id: number }): Promise<unknown>;
}

export interface BackupDeps {
  library: Library;
  build(): Promise<BuiltBackup>;
  /** Frees the built file. */
  release(): Promise<void>;
  downloads: DownloadsApi;
  now(): number;
  wait(ms: number): Promise<void>;
}

const POLL_MS = 250;
const GIVE_UP_MS = 5 * 60 * 1000;

export function backupName(kind: BackupKind, at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const time = `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  return `library-${day}-${time}-${kind}.jsonl.gz`;
}

/** Makes backups one at a time. Every outcome is recorded for the status display. */
export class BackupRunner {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: BackupDeps) {}

  run(kind: BackupKind): Promise<BackupResult> {
    return this.enqueue(() => this.attempt(kind));
  }

  /** Runs an automatic backup if one is due. */
  runIfDue(): Promise<BackupResult | null> {
    return this.enqueue(async () => {
      const { library, now } = this.deps;
      const [settings, status, change] = await Promise.all([
        library.settings(),
        library.backupStatus(),
        library.changeCounter(),
      ]);
      const due = isBackupDue({ autoBackup: settings.autoBackup, status, change, now: now() });
      return due ? this.attempt('automatic') : null;
    });
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async attempt(kind: BackupKind): Promise<BackupResult> {
    const { library, now } = this.deps;
    const startedAt = now();
    try {
      let done: DownloadState;
      let change: number;
      try {
        const built = await this.deps.build();
        change = built.change;
        done = await this.download(built, `${BACKUP_FOLDER}/${backupName(kind, startedAt)}`);
      } finally {
        await this.deps.release();
      }
      await library.recordBackupSuccess({ change, startedAt, path: done.filename });
      if (kind === 'automatic') await this.prune({ downloadId: done.id, path: done.filename, at: startedAt });
      return { ok: true, path: done.filename };
    } catch (error) {
      const message = explain(error, 'making the backup');
      await library.recordBackupFailure(message, error instanceof MisplacedBackupError ? startedAt : null);
      return { ok: false, error: message };
    }
  }

  /** Saves the file and returns only once Chrome confirms it is complete and in the right place. */
  private async download(built: BuiltBackup, filename: string): Promise<DownloadState> {
    const { downloads, wait } = this.deps;
    const id = await downloads.download({ url: built.url, filename, saveAs: false, conflictAction: 'uniquify' });
    let item: DownloadState | undefined;
    for (let waited = 0; ; waited += POLL_MS) {
      [item] = await downloads.search({ id });
      if (!item) throw new UserError('Chrome lost track of the backup while saving it.');
      if (item.state !== 'in_progress') break;
      if (waited >= GIVE_UP_MS) {
        await downloads.cancel(id);
        throw new UserError(`Saving the backup took too long. If Chrome asked where to save it, turn off "Ask where to save each file before downloading" in Chrome's download settings.`);
      }
      await wait(POLL_MS);
    }
    if (item.state !== 'complete') {
      if (item.error === 'USER_CANCELED') throw new UserError('The backup was cancelled before it was saved.');
      throw new UserError(`Chrome couldn't save the backup (${item.error ?? 'unknown error'}).`);
    }
    if (!item.exists || item.fileSize !== built.size) throw new UserError('The saved backup is incomplete.');
    if (!item.filename.replaceAll('\\', '/').endsWith(`/${filename}`)) {
      throw new MisplacedBackupError(`The backup was saved as ${item.filename}, not in the ${BACKUP_FOLDER} folder. Check Chrome's download settings and any extension that renames downloads.`);
    }
    return item;
  }

  /** Runs after a new automatic backup is safely written, so there is always a newer one. */
  private async prune(latest: { downloadId: number; path: string; at: number }): Promise<void> {
    const { library, downloads } = this.deps;
    const files = [...(await library.backupStatus()).autoFiles, latest];
    while (files.length > KEEP_AUTOMATIC) {
      const old = files.shift();
      if (!old) break;
      try {
        const [item] = await downloads.search({ id: old.downloadId });
        // Only ever delete the exact file this extension wrote.
        if (item?.filename === old.path) {
          if (item.exists) await downloads.removeFile(old.downloadId);
          await downloads.erase({ id: old.downloadId });
        }
      } catch (error) {
        console.warn('Could not delete an old automatic backup', error);
      }
    }
    await library.setAutoBackupFiles(files);
  }
}
