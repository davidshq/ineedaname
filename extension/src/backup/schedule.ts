import type { BackupStatus } from '../store/types';

export const DAY = 24 * 60 * 60 * 1000;
export const KEEP_AUTOMATIC = 14;
export const WARN_AFTER = 3 * DAY;

/** Whether an automatic backup should run now. Checked hourly and when the browser starts. */
export function isBackupDue(o: { autoBackup: boolean; status: BackupStatus; change: number; now: number }): boolean {
  if (!o.autoBackup || o.change === o.status.lastSuccessChange) return false;
  // A misplaced file is still a copy of the library, so trying again each hour would pile copies up.
  return isDayOld(o.status.lastSuccessAt, o.now) && isDayOld(o.status.misplacedAt, o.now);
}

/** True for a time in the future too: the clock was wrong then, so its real age is unknown. */
function isDayOld(at: number | null, now: number): boolean {
  return at === null || now < at || now - at >= DAY;
}

export type BackupWarning = { kind: 'failed'; reason: string } | { kind: 'overdue'; since: number };

export function backupWarning(o: { status: BackupStatus; unsavedSince: number | null; now: number }): BackupWarning | null {
  if (o.status.error !== null) return { kind: 'failed', reason: o.status.error };
  if (o.unsavedSince !== null && o.now - o.unsavedSince >= WARN_AFTER) return { kind: 'overdue', since: o.unsavedSince };
  return null;
}
