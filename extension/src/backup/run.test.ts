import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../store/library';
import { BACKUP_FOLDER, BackupRunner, type DownloadsApi } from './run';
import { DAY, backupWarning } from './schedule';

const HOUR = DAY / 24;
let n = 0;
let now: number;
let library: Library;
let files: Map<number, { filename: string; exists: boolean }>;
let outcome: { state: string; error?: string; fileSize?: number; folder?: string };
let runner: BackupRunner;
let saves = 0;

beforeEach(() => {
  now = new Date(2026, 0, 1, 12).getTime();
  library = new Library(`run-${n++}`, () => now);
  files = new Map();
  outcome = { state: 'complete' };
  let id = 0;
  const downloads: DownloadsApi = {
    async download({ filename }) {
      const made = { filename: `${outcome.folder ?? '/home/u/Downloads'}/${filename}`, exists: outcome.state === 'complete' };
      files.set(++id, made);
      return id;
    },
    async search({ id }) {
      const f = files.get(id);
      return f ? [{ id, state: outcome.state, error: outcome.error, fileSize: outcome.fileSize ?? 10, ...f }] : [];
    },
    cancel: async () => undefined,
    async removeFile(id) {
      const f = files.get(id);
      if (!f?.exists) throw new Error('gone');
      f.exists = false;
    },
    erase: async ({ id }) => files.delete(id),
  };
  runner = new BackupRunner({
    library,
    downloads,
    build: async () => ({ url: 'blob:x', size: 10, change: await library.changeCounter() }),
    release: async () => undefined,
    now: () => now,
    wait: async () => undefined,
  });
});

const change = () =>
  library.savePage({ url: `https://example.com/${saves++}`, title: '', description: '', tags: [], collections: [], private: true });
const onDisk = () => [...files.values()].filter((f) => f.exists).map((f) => f.filename);

describe('when automatic backups run', () => {
  it('runs for a changed library, then waits a day and for another change', async () => {
    expect(await runner.runIfDue()).toBeNull();
    await change();
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
    now += 2 * DAY;
    expect(await runner.runIfDue()).toBeNull();
    await change();
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
    await change();
    now += 23 * HOUR;
    expect(await runner.runIfDue()).toBeNull();
    now += HOUR;
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
  });

  it('runs when the last backup is dated in the future, because the clock was wrong then', async () => {
    const today = now;
    now += 400 * DAY;
    await change();
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
    now = today;
    await change();
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
    await change();
    expect(await runner.runIfDue()).toBeNull();
  });

  it('waits a day after a file was saved in the wrong folder, and leaves that file alone', async () => {
    await change();
    const original = files.set.bind(files);
    files.set = (id, f) => original(id, { ...f, filename: `/home/u/Sorted/${id}.gz` });
    for (let hour = 0; hour < 24; hour++) {
      await runner.runIfDue();
      now += HOUR;
    }
    expect(onDisk()).toEqual(['/home/u/Sorted/1.gz']);
    expect(await library.backupStatus()).toMatchObject({ error: expect.stringContaining(BACKUP_FOLDER) });
    files.set = original;
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
    expect(await library.backupStatus()).toMatchObject({ error: null, misplacedAt: null });
  });

  it('tries again at the next check after any other failure', async () => {
    await change();
    outcome = { state: 'interrupted', error: 'FILE_NO_SPACE' };
    expect(await runner.runIfDue()).toMatchObject({ ok: false });
    now += HOUR;
    outcome = { state: 'complete' };
    expect(await runner.runIfDue()).toMatchObject({ ok: true });
  });

  it('does not run when turned off', async () => {
    await library.updateSettings({ autoBackup: false });
    await change();
    expect(await runner.runIfDue()).toBeNull();
  });

  it('makes one backup when two checks arrive together', async () => {
    await change();
    const results = await Promise.all([runner.runIfDue(), runner.runIfDue()]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe('keeping old backups', () => {
  async function daily(count: number) {
    for (let i = 0; i < count; i++) {
      await change();
      now += DAY;
      await runner.runIfDue();
    }
  }

  it('keeps the 14 newest automatic backups and every manual one', async () => {
    await change();
    await runner.run('manual');
    await daily(14);
    expect(onDisk()).toHaveLength(15);
    const oldest = onDisk().find((f) => f.includes('automatic'));
    await daily(1);
    expect(onDisk()).toHaveLength(15);
    expect(onDisk()).not.toContain(oldest);
    expect(onDisk().filter((f) => f.includes('manual'))).toHaveLength(1);
  });

  it('deletes nothing when a new backup fails', async () => {
    await daily(14);
    const before = onDisk();
    outcome = { state: 'interrupted', error: 'FILE_NO_SPACE' };
    await daily(1);
    outcome = { state: 'complete' };
    expect(onDisk()).toEqual(before);
  });

  it('never deletes a file that is not the one it wrote', async () => {
    await daily(14);
    const first = files.get(1);
    if (!first) throw new Error('no file');
    first.filename = '/home/u/Downloads/something-else.pdf';
    await daily(1);
    expect(first.exists).toBe(true);
  });

  it('carries on when an old backup was already removed by hand', async () => {
    await daily(14);
    files.delete(1);
    await daily(1);
    expect((await library.backupStatus()).autoFiles).toHaveLength(14);
    expect(await library.backupStatus()).toMatchObject({ error: null });
  });
});

describe('failures are noticed', () => {
  it.each([
    ['cancelled', { state: 'interrupted', error: 'USER_CANCELED' }, 'cancelled'],
    ['disk error', { state: 'interrupted', error: 'FILE_NO_SPACE' }, 'FILE_NO_SPACE'],
    ['wrong size', { state: 'complete', fileSize: 9 }, 'incomplete'],
    ['never finishes', { state: 'in_progress' }, 'too long'],
  ])('%s', async (_name, result, message) => {
    await change();
    outcome = result;
    const done = await runner.run('manual');
    expect(done).toMatchObject({ ok: false, error: expect.stringContaining(message) });
    const status = await library.backupStatus();
    expect(status.lastSuccessAt).toBeNull();
    expect(backupWarning({ status, unsavedSince: now, now })).toMatchObject({ kind: 'failed' });
  });

  it('a renamed file', async () => {
    await change();
    const original = files.set.bind(files);
    files.set = (id, f) => original(id, { ...f, filename: '/home/u/Downloads/library.gz' });
    expect(await runner.run('manual')).toMatchObject({ ok: false, error: expect.stringContaining(BACKUP_FOLDER) });
  });

  it('warns after three days of changes with no backup', () => {
    const status = { lastSuccessAt: null, lastSuccessChange: 0, lastSuccessPath: null, error: null, misplacedAt: null, autoFiles: [] };
    expect(backupWarning({ status, unsavedSince: now, now: now + 3 * DAY - 1 })).toBeNull();
    expect(backupWarning({ status, unsavedSince: now, now: now + 3 * DAY })).toMatchObject({ kind: 'overdue' });
    expect(backupWarning({ status, unsavedSince: null, now: now + 30 * DAY })).toBeNull();
  });
});
