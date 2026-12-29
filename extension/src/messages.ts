import type { BackupKind, BackupResult, BuiltBackup } from './backup/run';

export type Message =
  /** Pages that changed, or null when it could be any of them. */
  | { type: 'library-changed'; keys: string[] | null }
  /** Highlighting was turned off or on for these sites. */
  | { type: 'sites-changed'; sites: string[] }
  | { type: 'back-up'; kind: BackupKind }
  /** From the worker to the offscreen page. */
  | { type: 'build-backup' };

/** Tells the worker and any other open extension page about a change. */
export async function announceChange(keys: string[] | null): Promise<void> {
  try {
    await browser.runtime.sendMessage({ type: 'library-changed', keys } satisfies Message);
  } catch (error) {
    // The change itself is already stored. Icons catch up when a tab is next shown.
    console.warn('Could not announce a library change', error);
  }
}

/** Tells open tabs that highlighting was turned off or on for these sites. */
export async function announceSites(sites: string[]): Promise<void> {
  try {
    await browser.runtime.sendMessage({ type: 'sites-changed', sites } satisfies Message);
  } catch (error) {
    // The setting is stored. Open tabs follow when they are reloaded.
    console.warn('Could not announce a change of the blocked sites', error);
  }
}

export async function requestBackup(kind: BackupKind): Promise<BackupResult> {
  return browser.runtime.sendMessage({ type: 'back-up', kind } satisfies Message);
}

export async function requestBuild(): Promise<BuiltBackup | { error: string }> {
  return browser.runtime.sendMessage({ type: 'build-backup' } satisfies Message);
}
